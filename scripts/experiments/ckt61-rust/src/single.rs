//! Small standard single-character prefix tree, compiled from raw dictionary rows.
//! No observed candidates or final layout scores are embedded in this model.
use super::{CompletionFees, Motor};
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Lexicon {
    tone: bool,
    tone_in_sound: bool,
    texts: Vec<String>,
    entries: Vec<Entry>,
    targets: Vec<[usize; 4]>,
}
#[derive(Deserialize)]
struct Entry {
    text: usize,
    sound: [usize; 2],
    reading: usize,
    weight: f64,
    order: usize,
    sequences: Vec<String>,
    unknown: bool,
    #[serde(default, rename = "unknownStroke")]
    unknown_stroke: bool,
    exact: Vec<String>,
    literal: bool,
    #[serde(default = "default_true", rename = "occupiesBucket")]
    occupies_bucket: bool,
}
fn default_true() -> bool {
    true
}
pub(super) struct Outcome {
    pub code: Vec<u8>,
    pub rank: usize,
    pub motor: f64,
    pub aux: usize,
}
fn sound(tokens: [usize; 2], lookup: &[u8]) -> [u8; 2] {
    [lookup[tokens[0]], lookup[tokens[1]]]
}
impl Lexicon {
    pub fn tone_in_query(&self) -> bool {
        self.tone_in_sound
    }
    pub fn occupied_sounds(&self, lookup: &[u8]) -> HashSet<[u8; 2]> {
        self.entries
            .iter()
            .filter(|e| e.occupies_bucket)
            .map(|e| sound(e.sound, lookup))
            .collect()
    }
    pub fn evaluate(
        &self,
        lookup: &[u8],
        motor: &Motor,
        fees: &CompletionFees,
        first: f64,
        maximum: usize,
    ) -> Result<HashMap<usize, Outcome>, String> {
        if !(2..=6).contains(&maximum) {
            return Err("single code limit must be two through six".into());
        }
        let mut groups: HashMap<[u8; 2], Vec<usize>> = HashMap::new();
        for (i, row) in self.entries.iter().enumerate() {
            groups.entry(sound(row.sound, lookup)).or_default().push(i);
        }
        let mut targets: HashMap<[u8; 2], Vec<&[usize; 4]>> = HashMap::new();
        for row in &self.targets {
            targets
                .entry(sound([row[2], row[3]], lookup))
                .or_default()
                .push(row);
        }
        let mut outcomes = HashMap::new();
        for (base, tasks) in targets {
            let entries = groups.get(&base).ok_or("single base has no candidates")?;
            let raw = self.merge(entries);
            let mut menus: HashMap<Vec<u8>, Vec<usize>> = HashMap::new();
            menus.insert(base.to_vec(), raw.clone());
            let mut known2 = HashMap::new();
            if let Some(&e) = raw.first() {
                known2.insert(self.entries[e].text, 2usize);
            }
            let by_text: HashMap<_, _> = raw.iter().map(|&e| (self.entries[e].text, e)).collect();
            let mut required: BTreeSet<Vec<u8>> = BTreeSet::new();
            for task in &tasks {
                let e = *by_text
                    .get(&task[1])
                    .ok_or_else(|| format!("single primary missing {}", self.texts[task[1]]))?;
                let routes: Vec<_> = if self.tone_in_sound {
                    entries
                        .iter()
                        .copied()
                        .filter(|&i| self.entries[i].text == task[1])
                        .collect()
                } else {
                    vec![e]
                };
                for e in routes {
                    for s in &self.entries[e].sequences {
                        let b = s.as_bytes();
                        for n in 1..=b.len().min(maximum - 2) {
                            required.insert(b[..n].to_vec());
                        }
                    }
                }
            }
            let mut tone_sources: HashMap<u8, Vec<usize>> = HashMap::new();
            for depth in 1..=maximum - 2 {
                for suffix in required.iter().filter(|s| s.len() == depth) {
                    let source: &[usize] = if self.tone_in_sound {
                        tone_sources.entry(suffix[0]).or_insert_with(|| {
                            self.merge(
                                &entries
                                    .iter()
                                    .copied()
                                    .filter(|&e| self.matches(e, &suffix[..1]))
                                    .collect::<Vec<_>>(),
                            )
                        })
                    } else {
                        &raw
                    };
                    let mut ids: Vec<_> = source
                        .iter()
                        .copied()
                        .filter(|&e| self.matches(e, suffix))
                        .collect();
                    self.priority(&mut ids, suffix);
                    let mut known = known2.clone();
                    for n in 1..depth {
                        let mut prefix = base.to_vec();
                        prefix.extend_from_slice(&suffix[..n]);
                        if let Some(&e) = menus.get(&prefix).and_then(|v| v.first()) {
                            known.insert(self.entries[e].text, n + 2);
                        }
                    }
                    self.postpone(&mut ids, &known);
                    let mut code = base.to_vec();
                    code.extend_from_slice(suffix);
                    menus.insert(code, ids);
                }
            }
            for task in tasks {
                let mut codes = HashSet::new();
                codes.insert(base.to_vec());
                let routes: Vec<_> = if self.tone_in_sound {
                    entries
                        .iter()
                        .copied()
                        .filter(|&e| self.entries[e].text == task[1])
                        .collect()
                } else {
                    vec![by_text[&task[1]]]
                };
                for e in routes {
                    for s in &self.entries[e].sequences {
                        for n in 1..=s.len().min(maximum - 2) {
                            let mut c = base.to_vec();
                            c.extend_from_slice(&s.as_bytes()[..n]);
                            codes.insert(c);
                        }
                    }
                }
                let mut best: Option<Outcome> = None;
                for code in codes {
                    let Some(ids) = menus.get(&code) else {
                        continue;
                    };
                    let Some(pos) = ids.iter().position(|&e| self.entries[e].text == task[1])
                    else {
                        continue;
                    };
                    let rank = pos + 1;
                    let physical: Vec<_> = code.iter().map(u8::to_ascii_uppercase).collect();
                    let candidate = Outcome {
                        aux: code.len() - 2,
                        motor: motor.cost(&physical)
                            + first
                            + fees.action * (usize::from(rank > 1) + (rank - 1) / 6) as f64,
                        code,
                        rank,
                    };
                    if best.as_ref().is_none_or(|b| better(&candidate, b)) {
                        best = Some(candidate);
                    }
                }
                outcomes.insert(task[0], best.ok_or("unresolved lexical single")?);
            }
        }
        Ok(outcomes)
    }
    fn matches(&self, e: usize, suffix: &[u8]) -> bool {
        let r = &self.entries[e];
        r.unknown && !r.literal
            || self.tone_in_sound
                && r.unknown_stroke
                && r.sequences
                    .iter()
                    .any(|s| s.as_bytes().first() == suffix.first())
            || r.sequences.iter().any(|s| s.as_bytes().starts_with(suffix))
    }
    fn priority(&self, ids: &mut [usize], suffix: &[u8]) {
        if self.tone && suffix.len() < 2 {
            return;
        }
        let rank = |e: usize| {
            let r = &self.entries[e];
            if r.literal {
                0
            } else if r.unknown || self.tone && r.unknown_stroke {
                2
            } else if !self.tone || r.exact.iter().any(|s| s.as_bytes() == &suffix[1..]) {
                0
            } else {
                1
            }
        };
        let max = if self.tone { 10 } else { 100 };
        let end = ids
            .iter()
            .take(max)
            .position(|&e| rank(e) == 0)
            .map(|p| p + 1)
            .unwrap_or(ids.len().min(max));
        ids[..end].sort_by_key(|&e| rank(e));
    }
    fn postpone(&self, ids: &mut [usize], known: &HashMap<usize, usize>) {
        let end = ids.len().min(10);
        let first = ids[..end]
            .iter()
            .copied()
            .find(|&e| !known.contains_key(&self.entries[e].text));
        ids[..end].sort_by_key(|&e| {
            if Some(e) == first {
                (0, 0)
            } else if let Some(&n) = known.get(&self.entries[e].text) {
                (1, usize::MAX - n)
            } else {
                (2, 0)
            }
        });
    }
    fn merge(&self, ids: &[usize]) -> Vec<usize> {
        let mut readings: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
        for &e in ids {
            readings.entry(self.entries[e].reading).or_default().push(e);
        }
        let mut chunks: Vec<_> = readings
            .into_values()
            .map(|mut ids| {
                ids.sort_by(|&a, &b| {
                    self.entries[b]
                        .weight
                        .total_cmp(&self.entries[a].weight)
                        .then(self.entries[a].order.cmp(&self.entries[b].order))
                });
                (ids, 0usize)
            })
            .collect();
        let mut out = Vec::with_capacity(ids.len());
        let mut seen = HashSet::new();
        let mut start = 0;
        while start < chunks.len() {
            // librime 1.13.1 partial_sort(first, first+1, last): equal heads
            // retain the chunk permutation produced by earlier replacements.
            for j in start + 1..chunks.len() {
                if self.entries[chunks[j].0[chunks[j].1]].weight
                    > self.entries[chunks[start].0[chunks[start].1]].weight
                {
                    chunks.swap(start, j);
                }
            }
            let (ids, cursor) = &mut chunks[start];
            let e = ids[*cursor];
            *cursor += 1;
            if seen.insert(self.entries[e].text) {
                out.push(e);
            }
            if *cursor == ids.len() {
                start += 1;
            }
        }
        out
    }
}
fn better(a: &Outcome, b: &Outcome) -> bool {
    (usize::from(a.rank > 1), a.code.len() + (a.rank - 1) / 6)
        .cmp(&(usize::from(b.rank > 1), b.code.len() + (b.rank - 1) / 6))
        .then(a.motor.total_cmp(&b.motor))
        .then(a.code.cmp(&b.code))
        .is_lt()
}
#[cfg(test)]
mod tests {
    use super::*;
    fn fixture() -> Lexicon {
        serde_json::from_value(serde_json::json!({"tone":true,"toneInSound":true,"texts":["倒","岛","丶","主"],"targets":[],"entries":[
            {"text":0,"sound":[3,26],"reading":0,"weight":24000.0,"order":0,"sequences":["aee"],"unknown":false,"exact":[],"literal":false},
            {"text":0,"sound":[3,26],"reading":1,"weight":10000.0,"order":1,"sequences":["uee"],"unknown":false,"exact":[],"literal":false},
            {"text":1,"sound":[3,26],"reading":1,"weight":3600.0,"order":2,"sequences":["uue"],"unknown":false,"exact":[],"literal":false},
            {"text":2,"sound":[18,46],"reading":2,"weight":1.0,"order":3,"sequences":["uo"],"unknown":false,"exact":["o"],"literal":false},
            {"text":3,"sound":[18,46],"reading":2,"weight":7000.0,"order":4,"sequences":["uoei"],"unknown":false,"exact":[],"literal":false}
        ]})).unwrap()
    }
    #[test]
    fn tone_in_sound_filters_readings_before_deduplicating_the_character() {
        let lex = fixture();
        assert_eq!(lex.merge(&[0, 1, 2]), vec![0, 2]);
        let tone3: Vec<_> = [0, 1, 2]
            .into_iter()
            .filter(|&e| lex.matches(e, b"u"))
            .collect();
        assert_eq!(lex.merge(&tone3), vec![1, 2]);
    }
    #[test]
    fn a_complete_one_stroke_symbol_precedes_a_longer_stroke_prefix() {
        let lex = fixture();
        let mut ids = vec![4, 3];
        lex.priority(&mut ids, b"uo");
        assert_eq!(ids, vec![3, 4]);
    }
    #[test]
    fn resolved_prefix_character_remains_in_the_next_menu() {
        let lex = fixture();
        let mut ids = vec![0, 2];
        let known = HashMap::from([(0, 2)]);
        lex.postpone(&mut ids, &known);
        assert_eq!(ids, vec![2, 0]);
    }
    #[test]
    fn equal_selection_count_prefers_fewer_keys_even_if_the_rank_is_larger() {
        let short = Outcome {
            code: b"su".to_vec(),
            rank: 5,
            motor: 100.0,
            aux: 0,
        };
        let long = Outcome {
            code: b"suuo".to_vec(),
            rank: 2,
            motor: 200.0,
            aux: 2,
        };
        assert!(better(&short, &long));
        assert!(!better(&long, &short));
    }
    #[test]
    fn first_choice_through_six_keys_beats_a_short_selection_path() {
        let selected = Outcome {
            code: b"ab".to_vec(),
            rank: 2,
            motor: 1.0,
            aux: 0,
        };
        let first = Outcome {
            code: b"abuiou".to_vec(),
            rank: 1,
            motor: 900.0,
            aux: 4,
        };
        assert!(better(&first, &selected));
        assert!(!better(&selected, &first));
    }
    #[test]
    fn unknown_stroke_symbols_keep_the_native_tone_gate() {
        let mut lex = fixture();
        lex.entries[0].unknown_stroke = true;
        lex.entries[0].sequences = vec!["a".into()];
        assert!(lex.matches(0, b"aui"));
        assert!(!lex.matches(0, b"ui"));
    }
}
