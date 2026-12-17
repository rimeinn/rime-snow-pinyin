//! CKT 6.1 fast annealing approximation: 5.2-style progressive resolution.
//! Word text remains until all reading groups finish; lexical singles use a small prefix tree.
use super::{CompletionFees, Data, Motor, Track, balance, power_score};
use serde_json::{Value, json};
use std::hash::{BuildHasherDefault, Hasher};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    time::Instant,
};
#[derive(Default)]
struct NumericHasher(u64);
impl Hasher for NumericHasher {
    fn finish(&self) -> u64 {
        let mut x = self.0;
        x ^= x >> 30;
        x = x.wrapping_mul(0xbf58476d1ce4e5b9);
        x ^= x >> 27;
        x = x.wrapping_mul(0x94d049bb133111eb);
        x ^ (x >> 31)
    }
    fn write(&mut self, bytes: &[u8]) {
        for &b in bytes {
            self.0 = self.0.rotate_left(7) ^ (b as u64);
        }
    }
    fn write_u64(&mut self, v: u64) {
        self.0 = self.0.rotate_left(21) ^ v.wrapping_mul(0x9e3779b97f4a7c15);
    }
}
type NumericMap<K, V> = HashMap<K, V, BuildHasherDefault<NumericHasher>>;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
struct Key([u64; 3]);
impl Key {
    fn new(code: &[u8]) -> Self {
        Self::from_iter(code.iter().copied())
    }
    fn mapped(tokens: &[u8], lookup: &[u8]) -> Self {
        Self::from_iter(tokens.iter().map(|&t| lookup[t as usize]))
    }
    fn from_iter(code: impl ExactSizeIterator<Item = u8>) -> Self {
        let len = code.len();
        assert!(len <= 30, "packed scorer supports up to 30 keys");
        let mut words = [0; 3];
        for (i, c) in code.enumerate() {
            let v = if c.is_ascii_uppercase() {
                c - b'A' + 26
            } else {
                c - b'a'
            } as u64;
            let bit = i * 6;
            let word = bit / 64;
            let shift = bit % 64;
            words[word] |= v << shift;
            if shift > 58 {
                words[word + 1] |= v >> (64 - shift);
            }
        }
        words[2] |= (len as u64) << 56;
        Self(words)
    }
}
#[derive(Clone, Copy)]
struct Path {
    signature: usize,
    aux: u8,
    fixed: u8,
}
struct Stage {
    len: usize,
    first: usize,
    count: usize,
}
struct Row {
    target: usize,
    task: Option<usize>,
    first: usize,
    count: usize,
}
#[derive(Clone, Copy)]
struct Edge {
    signature: u32,
    index: u32,
    len: u8,
}
pub(super) struct Prepared {
    edge_index: Vec<usize>,
    paths: Vec<Path>,
    stages: Vec<Stage>,
    rows: Vec<Row>,
    by_length: Vec<Vec<usize>>,
    aba: Vec<bool>,
    remaining: Vec<usize>,
    // Text-major, length-sorted reverse index. With prefix history enabled,
    // resolved words retain later candidate edges without being scored again.
    // Text-priority traversal keeps duplicate physical paths adjacent.
    text_offsets: Vec<usize>,
    text_edges: Vec<Edge>,
    text_priority: Vec<usize>,
    edge_quality: Vec<i32>,
    edge_weight: Vec<f64>,
}
impl Prepared {
    pub fn new(d: &Data) -> Self {
        let ns = d.signature_offsets.len() - 1;
        let mut aba = vec![false; ns];
        for &s in &d.aba_prefix_ids {
            aba[s] = true;
        }
        let len = |s: usize| d.signature_offsets[s + 1] - d.signature_offsets[s];
        let max = (0..ns).map(len).max().unwrap_or(0);
        let mut by_length = vec![Vec::new(); max + 1];
        let mut remaining = vec![0; d.order.len()];
        for &t in &d.targets {
            remaining[t] += 1;
        }
        let mut shadows: HashMap<usize, Vec<usize>> = HashMap::new();
        let mut prefixes = HashMap::new();
        for s in 0..ns {
            by_length[len(s)].push(s);
            if aba[s] {
                prefixes.insert(
                    d.tokens[d.signature_offsets[s]..d.signature_offsets[s + 1]].to_vec(),
                    s,
                );
            }
            for &id in &d.competitor_ids[d.competitor_offsets[s]..d.competitor_offsets[s + 1]] {
                if remaining[id] > 0 || d.lengths[id] >= 5 && len(s) != d.lengths[id] {
                    continue;
                }
                shadows.entry(id).or_default().push(s);
            }
        }
        let mut all: Vec<(usize, Option<usize>, Vec<Path>)> =
            Vec::with_capacity(d.targets.len() + shadows.len());
        for ti in 0..d.targets.len() {
            let mut paths = Vec::new();
            let mut extra = Vec::new();
            for ri in d.task_offsets[ti]..d.task_offsets[ti + 1] {
                let s = d.route_ids[ri];
                paths.push(Path {
                    signature: s,
                    aux: d.route_aux[ri],
                    fixed: 0,
                });
                if d.task_lengths[ti] == 2 && len(s) == 4 && d.route_aux[ri] == 0 {
                    if let Some(&p) =
                        prefixes.get(&d.tokens[d.signature_offsets[s]..d.signature_offsets[s] + 3])
                    {
                        extra.push(p);
                    }
                }
            }
            extra.sort_unstable();
            extra.dedup();
            for p in extra {
                if !paths.iter().any(|v| v.signature == p) {
                    paths.push(Path {
                        signature: p,
                        aux: 0,
                        fixed: 0,
                    });
                }
            }
            if d.task_fixed[ti] != 0 {
                paths.push(Path {
                    signature: 0,
                    aux: 0,
                    fixed: d.task_fixed[ti],
                });
            }
            all.push((d.targets[ti], Some(ti), paths));
        }
        let fixed: HashMap<_, _> = d
            .fixed
            .iter()
            .map(|(c, id)| (*id, c.as_bytes()[0]))
            .collect();
        let mut shadow_ids: Vec<_> = shadows.into_iter().collect();
        shadow_ids.sort_unstable_by_key(|r| r.0);
        for (id, mut signatures) in shadow_ids {
            signatures.sort_unstable();
            signatures.dedup();
            remaining[id] = 1;
            let mut paths: Vec<_> = signatures
                .into_iter()
                .map(|signature| Path {
                    signature,
                    aux: 0,
                    fixed: 0,
                })
                .collect();
            if let Some(&c) = fixed.get(&id) {
                paths.push(Path {
                    signature: 0,
                    aux: 0,
                    fixed: c,
                });
            }
            all.push((id, None, paths));
        }
        let mut result = Self {
            edge_index: Vec::new(),
            paths: Vec::new(),
            stages: Vec::new(),
            rows: Vec::new(),
            by_length,
            aba,
            remaining,
            text_offsets: Vec::new(),
            text_edges: Vec::new(),
            text_priority: Vec::new(),
            edge_quality: vec![0; d.competitor_ids.len()],
            edge_weight: vec![0.0; d.competitor_ids.len()],
        };
        for (target, task, mut paths) in all {
            paths.sort_by_key(|p| if p.fixed != 0 { 1 } else { len(p.signature) });
            let first = result.stages.len();
            let mut i = 0;
            while i < paths.len() {
                let n = if paths[i].fixed != 0 {
                    1
                } else {
                    len(paths[i].signature)
                };
                let begin = i;
                i += 1;
                while i < paths.len()
                    && (if paths[i].fixed != 0 {
                        1
                    } else {
                        len(paths[i].signature)
                    }) == n
                {
                    i += 1;
                }
                let start = result.paths.len();
                result.paths.extend_from_slice(&paths[begin..i]);
                for p in &paths[begin..i] {
                    result.edge_index.push(if p.fixed != 0 {
                        usize::MAX
                    } else {
                        let start = d.competitor_offsets[p.signature];
                        start
                            + d.competitor_ids[start..d.competitor_offsets[p.signature + 1]]
                                .iter()
                                .position(|&id| id == target)
                                .expect("path target missing from competitors")
                    });
                }
                result.stages.push(Stage {
                    len: n,
                    first: start,
                    count: i - begin,
                });
            }
            result.rows.push(Row {
                target,
                task,
                first,
                count: result.stages.len() - first,
            });
        }
        let mut counts = vec![0; d.order.len()];
        for &id in &d.competitor_ids {
            counts[id] += 1;
        }
        result.text_offsets.push(0);
        for count in counts {
            result
                .text_offsets
                .push(result.text_offsets.last().unwrap() + count);
        }
        let mut cursor = result.text_offsets[..d.order.len()].to_vec();
        assert!(ns <= u32::MAX as usize && d.competitor_ids.len() <= u32::MAX as usize);
        result.text_edges = vec![
            Edge {
                signature: 0,
                index: 0,
                len: 0
            };
            d.competitor_ids.len()
        ];
        for signatures in &result.by_length {
            for &s in signatures {
                for j in d.competitor_offsets[s]..d.competitor_offsets[s + 1] {
                    let id = d.competitor_ids[j];
                    result.text_edges[cursor[id]] = Edge {
                        signature: s as u32,
                        index: j as u32,
                        len: len(s) as u8,
                    };
                    cursor[id] += 1;
                }
            }
        }
        for s in 0..ns {
            let tokens = &d.tokens[d.signature_offsets[s]..d.signature_offsets[s + 1]];
            for j in d.competitor_offsets[s]..d.competitor_offsets[s + 1] {
                result.edge_quality[j] =
                    route_quality(tokens, d.lengths[d.competitor_ids[j]], &d.capacity);
                result.edge_weight[j] =
                    d.competition_weights.get(j).copied().unwrap_or_else(|| {
                        d.priority_weights
                            .get(d.competitor_ids[j])
                            .copied()
                            .unwrap_or(0.0)
                    }) * route_credibility(tokens, d.lengths[d.competitor_ids[j]]);
            }
        }
        result.text_priority = (0..d.order.len())
            .filter(|&id| result.remaining[id] > 0)
            .collect();
        result.text_priority.sort_unstable_by_key(|&id| d.order[id]);
        result
    }
    pub fn score(&self, d: &Data, motor: &Motor, request: &Value) -> Result<Value, String> {
        let began = Instant::now();
        let adjusted = policy_tokens(d, &request["wordAuxiliaryPolicy"])?;
        let code_tokens = adjusted
            .as_ref()
            .map(|x| x.0.as_slice())
            .unwrap_or(&d.tokens);
        let options = &request["options"];
        let fees = CompletionFees::new(options)?;
        let ownership = options["abaOwnership"].as_bool().unwrap_or(true);
        let single_postpone = options["singlePostpone"].as_bool().unwrap_or(false);
        let mut lookup = Vec::new();
        for role in ["initial", "final"] {
            let v = request["layout"][role]
                .as_str()
                .ok_or("missing layout")?
                .as_bytes();
            if v.len() != 26 || !v.iter().all(u8::is_ascii_lowercase) {
                return Err("layout requires 26 lowercase keys per role".into());
            }
            lookup.extend_from_slice(v);
        }
        lookup.extend(b'a'..=b'z');
        lookup.extend(lookup.clone().iter().map(u8::to_ascii_uppercase));
        // Optional research namespace: 18 independent rhyme roots x 3 tone rows.
        // This permits regrouping roots without freezing production physical buckets.
        if let Some(finals) = request["layout"]["rootFinals"].as_str() {
            if finals.len() != 54 || !finals.as_bytes().iter().all(u8::is_ascii_lowercase) {
                return Err("rootFinals requires 54 lowercase keys (three rows x 18 roots)".into());
            }
            lookup.extend_from_slice(finals.as_bytes());
        }
        if d.tokens.iter().any(|&t| t as usize >= lookup.len()) {
            return Err("input requires the explicit rhyme-root layout namespace".into());
        }
        let lexical_singles = options["singlePredictor"].as_str() == Some("lexical-prefix");
        if lexical_singles && options["excludeAlphanumeric"].as_bool() != Some(true) {
            return Err("lexical single model requires the declared no-alphanumeric policy".into());
        }
        let shift_ms = options["shiftRunMs"].as_f64().unwrap_or(0.0);
        let first_key_ms = options["firstKeyMs"].as_f64().unwrap_or(120.0);
        if !first_key_ms.is_finite() || first_key_ms < 0.0 {
            return Err("invalid first-key cost".into());
        }
        if !shift_ms.is_finite() || shift_ms < 0.0 {
            return Err("invalid Shift cost".into());
        }
        if options["legacyEngineering"].as_bool() == Some(true) {
            return Err("legacyEngineering unsupported".into());
        }
        if options["standardFixed"].as_bool() == Some(true) && d.standard_fixed.is_empty() {
            return Err(
                "standardFixed requires prepare-ckt61-progressive.ts input metadata".into(),
            );
        }
        let aba_selectable = options["abaSelectable"].as_bool().unwrap_or(true);
        let balanced = options["lengthBalance"].as_bool().unwrap_or(true);
        let word_history = options["wordCandidateHistory"].as_bool().unwrap_or(false);
        let word_quality = options["wordRouteQuality"].as_bool().unwrap_or(false);
        let tone_in_query = d
            .single_lexicon
            .as_ref()
            .is_some_and(|lex| lex.tone_in_query());
        let word_shortest = options["wordShortest"].as_bool().unwrap_or(false);
        let profiling = options["profile"].as_bool() == Some(true);
        let aba_code = |code: &[u8]| {
            code.len() == 3
                && !b"aeuio".contains(&code[0])
                && b"aeuio".contains(&code[1])
                && !b"aeuio".contains(&code[2])
                && code.iter().all(u8::is_ascii_lowercase)
        };
        let mut keys = vec![Key([0; 3]); self.aba.len()];
        let mut eligible = vec![true; self.aba.len()];
        let occupied = if options["wordVacancyPaths"].as_bool() == Some(true) {
            Some(
                d.single_lexicon
                    .as_ref()
                    .ok_or("vacancy paths require single lexicon")?
                    .occupied_sounds(&lookup),
            )
        } else {
            None
        };
        for s in 0..keys.len() {
            let tokens = &code_tokens[d.signature_offsets[s]..d.signature_offsets[s + 1]];
            if tokens.len() > 30 {
                return Err("template exceeds packed maximum of 30 keys".into());
            }
            keys[s] = Key::mapped(tokens, &lookup);
            if d.capacity == "21x26"
                && tokens.len() >= 4
                && tokens[..3].iter().all(|&t| token_role(t) == 0)
            {
                if let Some(occupied) = &occupied {
                    let vacant = !occupied
                        .contains(&[lookup[tokens[2] as usize], lookup[tokens[3] as usize]]);
                    if token_role(tokens[3]) == 2 {
                        eligible[s] = vacant;
                    } else if token_role(tokens[3]) == 1 {
                        eligible[s] = !vacant;
                    }
                }
            }
            if self.aba[s] {
                let mut code = [0; 3];
                if tokens.len() == 3 {
                    for (i, &t) in tokens.iter().enumerate() {
                        code[i] = lookup[t as usize];
                    }
                    eligible[s] = aba_code(&code);
                } else {
                    eligible[s] = false;
                }
            }
        }
        if let Some((_, valid)) = &adjusted {
            for (e, v) in eligible.iter_mut().zip(valid) {
                *e &= v;
            }
        }
        let owners: HashMap<usize, Option<Key>> = d
            .aba_owners
            .iter()
            .filter(|_| ownership)
            .map(|(id, t)| (*id, t.as_ref().map(|t| Key::mapped(t, &lookup))))
            .collect();
        // Preserve serialized ownership order on overlapping physical slots.
        // Iterating a HashMap here would make the chosen owner nondeterministic.
        let selected: HashMap<Key, usize> = d
            .aba_owners
            .iter()
            .filter(|_| ownership)
            .filter_map(|(id, t)| t.as_ref().map(|t| (Key::mapped(t, &lookup), *id)))
            .collect();
        let mut fixed: HashMap<Key, usize> = d
            .fixed
            .iter()
            .map(|(c, id)| (Key::new(c.as_bytes()), *id))
            .collect();
        if options["standardFixed"].as_bool() == Some(true) {
            for (tokens, id) in &d.standard_fixed {
                fixed.entry(Key::mapped(tokens, &lookup)).or_insert(*id);
            }
        }
        let mut remaining = self.remaining.clone();
        let single_outcomes = if lexical_singles {
            d.single_lexicon
                .as_ref()
                .ok_or("single lexical input missing")?
                .evaluate(
                    &lookup,
                    motor,
                    &fees,
                    first_key_ms,
                    options["singleMaxCodeLength"].as_u64().unwrap_or(4) as usize,
                )?
        } else {
            HashMap::new()
        };
        let mut single_known = vec![0usize; d.order.len()];
        let mut active: Vec<usize> = (0..self.rows.len())
            .filter(|&i| !lexical_singles || d.lengths[self.rows[i].target] != 1)
            .collect();
        let mut next_stage = vec![0; self.rows.len()];
        let mut outcomes = vec![None; d.targets.len()];
        let mut outcome_keys = vec![usize::MAX; d.targets.len()];
        let mut cache: NumericMap<Key, f64> = NumericMap::default();
        let mut edge_ranks = vec![0usize; d.competitor_ids.len()];
        let mut text_rank = vec![0usize; d.order.len()];
        let mut edge_next = vec![usize::MAX; d.competitor_ids.len()];
        let mut signature_bucket = vec![usize::MAX; keys.len()];
        let mut live_texts = self.text_priority.clone();
        let mut menu_first: NumericMap<Key, usize> = NumericMap::default();
        let mut native_ties: NumericMap<Key, Vec<usize>> = NumericMap::default();
        let audit_menus: Vec<_> = options["auditMenus"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .map(|s| (Key::new(s.as_bytes()), s))
            .collect();
        let mut menu_audit = Vec::new();
        let mut text_quality = vec![i32::MIN; d.order.len()];
        let mut text_weight = vec![0.0f64; d.order.len()];
        let mut text_reading = vec![usize::MAX; d.order.len()];
        let mut text_source_order = vec![usize::MAX; d.order.len()];
        let mut text_cursor = self.text_offsets[..d.order.len()].to_vec();
        let (mut bucket_ms, mut balance_ms, mut route_ms) = (0.0, 0.0, 0.0);
        let build_seconds = began.elapsed().as_secs_f64();
        for n in 1..self.by_length.len() {
            let bucket_start = profiling.then(Instant::now);
            let mut bucket_index: NumericMap<Key, usize> = NumericMap::default();
            let mut bucket_signatures: Vec<usize> = Vec::new();
            let mut three_main = Vec::new();
            let mut pair_main = Vec::new();
            let mut pair_aux = Vec::new();
            // Resolve physical bucket IDs in signature order for locality.
            // The live-text pass then uses integer indexing without hashing
            // or random access to the much larger packed-key array.
            for &s in &self.by_length[n] {
                if !eligible[s] {
                    continue;
                }
                let index = *bucket_index.entry(keys[s]).or_insert_with(|| {
                    bucket_signatures.push(s);
                    three_main.push(false);
                    pair_main.push(false);
                    pair_aux.push(false);
                    bucket_signatures.len() - 1
                });
                let tokens = &code_tokens[d.signature_offsets[s]..d.signature_offsets[s + 1]];
                if n == 4
                    && tokens
                        .iter()
                        .enumerate()
                        .all(|(i, &t)| token_role(t) == (i % 2) as u8)
                {
                    pair_main[index] = true;
                }
                if n > 4
                    && tokens[..4]
                        .iter()
                        .enumerate()
                        .all(|(i, &t)| token_role(t) == (i % 2) as u8)
                    && tokens[4..].iter().all(|&t| token_role(t) == 2)
                {
                    pair_aux[index] = true;
                }
                if n == 4
                    && tokens[..3].iter().all(|&t| token_role(t) == 0)
                    && token_role(tokens[3]) == 1
                {
                    three_main[index] = true;
                }
                signature_bucket[s] = index;
            }
            drop(bucket_index);
            let mut heads = vec![usize::MAX; bucket_signatures.len()];
            let mut tails = vec![usize::MAX; bucket_signatures.len()];
            live_texts.retain(|&id| {
                if lexical_singles && d.lengths[id] == 1 {
                    return false;
                }
                if remaining[id] == 0
                    && !(word_history && d.lengths[id] >= 2)
                    && !(single_postpone && single_known[id] > 0)
                {
                    return false;
                }
                let mut cursor = text_cursor[id];
                while cursor < self.text_offsets[id + 1] {
                    let edge = self.text_edges[cursor];
                    let s = edge.signature as usize;
                    if edge.len as usize != n {
                        break;
                    }
                    cursor += 1;
                    if !eligible[s] {
                        continue;
                    }
                    let index = signature_bucket[s];
                    let j = edge.index as usize;
                    if heads[index] == usize::MAX {
                        heads[index] = j;
                    } else {
                        edge_next[tails[index]] = j;
                    }
                    tails[index] = j;
                    edge_next[j] = usize::MAX;
                }
                text_cursor[id] = cursor;
                cursor != self.text_offsets[id + 1]
            });
            let mut ids = Vec::new();
            for (bi, &signature) in bucket_signatures.iter().enumerate() {
                if heads[bi] == usize::MAX {
                    continue;
                }
                let key = &keys[signature];
                ids.clear();
                let mut j = heads[bi];
                while j != usize::MAX {
                    let id = d.competitor_ids[j];
                    if ids.last() != Some(&id) {
                        ids.push(id);
                        text_quality[id] = i32::MIN;
                        text_weight[id] = 0.0;
                        text_reading[id] = usize::MAX;
                        text_source_order[id] = usize::MAX;
                    }
                    // This edge may share a physical code with a different
                    // route for the same text; retain its best route quality.
                    if word_quality {
                        if self.edge_quality[j] > text_quality[id] {
                            text_quality[id] = self.edge_quality[j];
                            text_weight[id] = self.edge_weight[j];
                            text_reading[id] =
                                d.competition_readings.get(j).copied().unwrap_or(usize::MAX);
                            text_source_order[id] =
                                d.competition_orders.get(j).copied().unwrap_or(d.order[id]);
                        } else if self.edge_quality[j] == text_quality[id] {
                            let reading =
                                d.competition_readings.get(j).copied().unwrap_or(usize::MAX);
                            let source_order =
                                d.competition_orders.get(j).copied().unwrap_or(d.order[id]);
                            if self.edge_weight[j] > text_weight[id]
                                || self.edge_weight[j] == text_weight[id]
                                    && (reading, source_order)
                                        < (text_reading[id], text_source_order[id])
                            {
                                text_weight[id] = self.edge_weight[j];
                                text_reading[id] = reading;
                                text_source_order[id] = source_order;
                            }
                        }
                    }
                    j = edge_next[j];
                }
                if word_quality
                    && ids.windows(2).any(|p| {
                        text_quality[p[0]] < text_quality[p[1]]
                            || text_quality[p[0]] == text_quality[p[1]]
                                && text_weight[p[0]] < text_weight[p[1]]
                            || text_quality[p[0]] == text_quality[p[1]]
                                && text_weight[p[0]] == text_weight[p[1]]
                                && (text_reading[p[0]], text_source_order[p[0]])
                                    > (text_reading[p[1]], text_source_order[p[1]])
                    })
                {
                    ids.sort_by(|&a, &b| {
                        text_quality[b]
                            .cmp(&text_quality[a])
                            .then(text_weight[b].total_cmp(&text_weight[a]))
                            .then(text_reading[a].cmp(&text_reading[b]))
                            .then(text_source_order[a].cmp(&text_source_order[b]))
                            .then(d.order[a].cmp(&d.order[b]))
                    });
                }
                if word_quality && n >= 4 {
                    order_predictive_tail(
                        &mut ids,
                        &d.lengths,
                        &d.order,
                        &text_quality,
                        &text_weight,
                        n,
                    );
                }
                if word_quality && !d.competition_readings.is_empty() {
                    if pair_main[bi]
                        && merge_pair_readings(
                            &mut ids,
                            &d.lengths,
                            &text_quality,
                            &text_weight,
                            &text_reading,
                            &text_source_order,
                        )
                    {
                        native_ties.insert(*key, ids.clone());
                    }
                    let tokens = &code_tokens
                        [d.signature_offsets[signature]..d.signature_offsets[signature + 1]];
                    let main_length = tokens
                        .iter()
                        .position(|&t| token_role(t) == 2)
                        .unwrap_or(tokens.len());
                    if pair_aux[bi] {
                        if tone_in_query {
                            merge_pair_readings(
                                &mut ids,
                                &d.lengths,
                                &text_quality,
                                &text_weight,
                                &text_reading,
                                &text_source_order,
                            );
                        } else {
                            let physical: Vec<_> = (0..4).map(|i| b'a' + key_at(*key, i)).collect();
                            if let Some(parent) = native_ties.get(&Key::new(&physical)) {
                                let mut pairs: Vec<_> = ids
                                    .iter()
                                    .copied()
                                    .filter(|&id| d.lengths[id] == 2)
                                    .collect();
                                pairs.sort_by(|&a, &b| {
                                    text_quality[b]
                                        .cmp(&text_quality[a])
                                        .then(text_weight[b].total_cmp(&text_weight[a]))
                                        .then_with(|| {
                                            parent
                                                .iter()
                                                .position(|&id| id == a)
                                                .unwrap_or(usize::MAX)
                                                .cmp(
                                                    &parent
                                                        .iter()
                                                        .position(|&id| id == b)
                                                        .unwrap_or(usize::MAX),
                                                )
                                        })
                                });
                                let mut stream = pairs.into_iter();
                                for id in &mut ids {
                                    if d.lengths[*id] == 2 {
                                        *id = stream.next().unwrap();
                                    }
                                }
                            }
                        }
                    }
                    if n == 3 && main_length == 3 || n == 4 && three_main[bi] {
                        let mut three: Vec<_> = ids
                            .iter()
                            .copied()
                            .filter(|&id| d.lengths[id] == 3)
                            .collect();
                        native_reading_merge(
                            &mut three,
                            &text_quality,
                            &text_weight,
                            &text_reading,
                            &text_source_order,
                        );
                        let mut stream = three.into_iter();
                        for id in &mut ids {
                            if d.lengths[*id] == 3 {
                                *id = stream.next().unwrap();
                            }
                        }
                        if ids.windows(2).any(|p| {
                            text_quality[p[0]] == text_quality[p[1]]
                                && text_weight[p[0]] == text_weight[p[1]]
                        }) {
                            native_ties.insert(*key, ids.clone());
                        }
                    } else if tone_in_query
                        && main_length == 4
                        && tokens[..4]
                            .iter()
                            .enumerate()
                            .all(|(i, &t)| token_role(t) == (i % 2) as u8)
                        && tokens[main_length..].iter().all(|&t| token_role(t) == 2)
                    {
                        // Tone auxiliaries gate readings in the native query;
                        // merge the filtered streams instead of inheriting the
                        // unfiltered main bucket's equal-weight permutation.
                        merge_pair_readings(
                            &mut ids,
                            &d.lengths,
                            &text_quality,
                            &text_weight,
                            &text_reading,
                            &text_source_order,
                        );
                    } else if tone_in_query
                        && main_length == 3
                        && tokens[main_length..].iter().all(|&t| token_role(t) == 2)
                    {
                        let mut three: Vec<_> = ids
                            .iter()
                            .copied()
                            .filter(|&id| d.lengths[id] == 3)
                            .collect();
                        native_reading_merge(
                            &mut three,
                            &text_quality,
                            &text_weight,
                            &text_reading,
                            &text_source_order,
                        );
                        let mut stream = three.into_iter();
                        for id in &mut ids {
                            if d.lengths[*id] == 3 {
                                *id = stream.next().unwrap();
                            }
                        }
                    } else if (3..=4).contains(&main_length)
                        && n > main_length
                        && tokens[main_length..].iter().all(|&t| token_role(t) == 2)
                    {
                        let physical: Vec<_> = tokens[..main_length]
                            .iter()
                            .map(|t| lookup[*t as usize])
                            .collect();
                        if let Some(parent) = native_ties.get(&Key::new(&physical)) {
                            ids.sort_by(|&a, &b| {
                                text_quality[b]
                                    .cmp(&text_quality[a])
                                    .then(text_weight[b].total_cmp(&text_weight[a]))
                                    .then_with(|| {
                                        parent
                                            .iter()
                                            .position(|&id| id == a)
                                            .unwrap_or(usize::MAX)
                                            .cmp(
                                                &parent
                                                    .iter()
                                                    .position(|&id| id == b)
                                                    .unwrap_or(usize::MAX),
                                            )
                                    })
                            });
                        }
                    }
                }
                if single_postpone && n <= 4 && ids.iter().all(|&id| d.lengths[id] == 1) {
                    postpone_singles(&mut ids, &single_known, n);
                }
                if balanced && d.capacity == "21x26" && n >= 4 {
                    // Uppercase tails bypass balance. The key contains case.
                    let code_lower = (0..n).all(|i| key_at(*key, i) < 26);
                    if code_lower {
                        let t = profiling.then(Instant::now);
                        ids = balance(ids, &d.lengths);
                        if let Some(t) = t {
                            balance_ms += t.elapsed().as_secs_f64() * 1000.0;
                        }
                    }
                }
                if ownership && n == 3 && d.capacity == "21x26" {
                    // Only genuine ABA buckets participate in ownership.
                    let chars: Vec<_> = (0..n).map(|i| b'a' + key_at(*key, i)).collect();
                    if aba_code(&chars) {
                        let blocked = |id: usize| {
                            if let Some(&owner) = selected.get(key) {
                                owner != id
                            } else {
                                owners.get(&id).is_some_and(|k| *k != Some(*key))
                            }
                        };
                        if ids.first().is_some_and(|&id| blocked(id)) {
                            if let Some(i) = ids.iter().position(|&id| !blocked(id)) {
                                let id = ids.remove(i);
                                ids.insert(0, id);
                            }
                        }
                    }
                }
                if let Some(&owner) = fixed.get(key) {
                    if remaining[owner] > 0 {
                        ids.retain(|&id| id != owner);
                        ids.insert(0, owner);
                    }
                }
                if word_history
                    && ids.iter().all(|&id| d.lengths[id] >= 2)
                    && !explicit_long_code(*key, n, &d.capacity)
                {
                    let mut code = [0u8; 30];
                    for (i, c) in code[..n].iter_mut().enumerate() {
                        let v = key_at(*key, i);
                        *c = if v < 26 { b'a' + v } else { b'A' + v - 26 };
                    }
                    let mut history = [(usize::MAX, 0); 30];
                    let mut count = 0;
                    for k in 2..n {
                        if let Some(&id) = menu_first.get(&Key::new(&code[..k])) {
                            history[count] = (id, k);
                            count += 1;
                        }
                    }
                    postpone_words(&mut ids, &history[..count]);
                    if let Some(&id) = ids.first() {
                        menu_first.insert(*key, id);
                    }
                }
                for (i, &id) in ids.iter().enumerate() {
                    text_rank[id] = i + 1;
                }
                if let Some((_, code)) = audit_menus.iter().find(|(k, _)| k == key) {
                    menu_audit.push(json!({"code":code,"ids":ids.iter().take(12).collect::<Vec<_>>(),"qualities":ids.iter().take(12).map(|&id| text_quality[id]).collect::<Vec<_>>()}));
                }
                let mut j = heads[bi];
                while j != usize::MAX {
                    edge_ranks[j] = text_rank[d.competitor_ids[j]];
                    j = edge_next[j];
                }
            }
            if let Some(t) = bucket_start {
                bucket_ms += t.elapsed().as_secs_f64() * 1000.0;
            }
            let route_start = profiling.then(Instant::now);
            let mut next = Vec::with_capacity(active.len());
            let mut finished = Vec::new();
            for r in active {
                let row = &self.rows[r];
                let si = row.first + next_stage[r];
                let st = &self.stages[si];
                if st.len != n {
                    next.push(r);
                    continue;
                }
                let mut best_rank = usize::MAX;
                for pi in st.first..st.first + st.count {
                    let p = self.paths[pi];
                    if p.fixed == 0
                        && (!eligible[p.signature] || self.aba[p.signature] && !aba_selectable)
                    {
                        continue;
                    }
                    let rank = if p.fixed != 0 {
                        1
                    } else {
                        edge_ranks[self.edge_index[pi]]
                    };
                    if rank == 0 {
                        continue;
                    }
                    if rank < best_rank {
                        best_rank = rank;
                    }
                }
                let terminal = next_stage[r] + 1 == row.count;
                if best_rank == usize::MAX {
                    if terminal {
                        return Err(format!("missing progressive target {:?}", row.task));
                    }
                    next_stage[r] += 1;
                    next.push(r);
                    continue;
                }
                if best_rank == 1 || terminal || word_shortest && row.task.is_some() {
                    if single_postpone && d.lengths[row.target] == 1 && best_rank == 1 {
                        single_known[row.target] = n;
                    }
                    if let Some(ti) = row.task {
                        let (mut best, mut best_cost) = (None, f64::INFINITY);
                        let (mut chosen_rank, mut chosen_keys) = (usize::MAX, usize::MAX);
                        let mut best_code = [0u8; 30];
                        let mut best_len = 0;
                        for pi in st.first..st.first + st.count {
                            let p = self.paths[pi];
                            if p.fixed == 0
                                && (!eligible[p.signature]
                                    || self.aba[p.signature] && !aba_selectable
                                    || edge_ranks[self.edge_index[pi]] == 0
                                    || !word_shortest
                                        && edge_ranks[self.edge_index[pi]] != best_rank)
                            {
                                continue;
                            }
                            let mut decoded = [0u8; 30];
                            let code = if p.fixed != 0 {
                                decoded[0] = p.fixed;
                                &decoded[..1]
                            } else {
                                decode_into(d, code_tokens, &lookup, p.signature, &mut decoded)
                            };
                            let shifts = code
                                .iter()
                                .enumerate()
                                .filter(|&(i, c)| {
                                    c.is_ascii_uppercase()
                                        && (i == 0 || !code[i - 1].is_ascii_uppercase())
                                })
                                .count();
                            let rank = if p.fixed != 0 {
                                1
                            } else {
                                edge_ranks[self.edge_index[pi]]
                            };
                            let physical_keys = code.len() + shifts + (rank - 1) / 6 + 1;
                            let mut physical = [0u8; 30];
                            for (i, c) in code.iter().enumerate() {
                                physical[i] = c.to_ascii_uppercase();
                            }
                            let physical = &physical[..code.len()];
                            let cost = *cache
                                .entry(Key::new(physical))
                                .or_insert_with(|| motor.cost(physical))
                                + first_key_ms
                                + shifts as f64 * shift_ms
                                + ((rank - 1) / 6) as f64 * fees.action
                                + if rank > 1 { fees.action } else { 0.0 };
                            let order = if word_shortest {
                                (rank > 1, physical_keys).cmp(&(chosen_rank > 1, chosen_keys))
                            } else {
                                std::cmp::Ordering::Equal
                            };
                            if order.is_lt()
                                || order.is_eq()
                                    && (cost < best_cost
                                        || (cost == best_cost
                                            && (code < &best_code[..best_len]
                                                || (code == &best_code[..best_len]
                                                    && p.aux
                                                        < best
                                                            .map(|i: usize| self.paths[i].aux)
                                                            .unwrap_or(u8::MAX)))))
                            {
                                best = Some(pi);
                                best_cost = cost;
                                chosen_rank = rank;
                                chosen_keys = physical_keys;
                                best_len = code.len();
                                best_code[..best_len].copy_from_slice(code);
                            }
                        }
                        let update = outcomes[ti].is_none_or(|(_, old_rank, old_cost)| {
                            !word_shortest
                                || (chosen_rank > 1, chosen_keys) < (old_rank > 1, outcome_keys[ti])
                                || (chosen_rank > 1, chosen_keys)
                                    == (old_rank > 1, outcome_keys[ti])
                                    && best_cost < old_cost
                        });
                        if update {
                            outcomes[ti] = Some((best.unwrap(), chosen_rank, best_cost));
                            outcome_keys[ti] = chosen_keys;
                        }
                    }
                }
                if best_rank == 1 || terminal {
                    finished.push(row.target);
                } else {
                    next_stage[r] += 1;
                    next.push(r);
                }
            }
            for id in finished {
                remaining[id] -= 1;
            }
            active = next;
            if let Some(t) = route_start {
                route_ms += t.elapsed().as_secs_f64() * 1000.0;
            }
        }
        if !active.is_empty() {
            return Err("unresolved progressive rows".into());
        }
        let mut tracks: [Track; 5] = std::array::from_fn(|_| Track::default());
        let mut fee_components = [[0.0; 6]; 5];
        let mut details = Vec::new();
        let audit_tasks: HashSet<usize> = options["auditTasks"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|v| v.as_u64().map(|n| n as usize))
            .collect();
        let mut audit = Vec::new();
        for (ti, v) in outcomes.iter().enumerate() {
            let mut decoded = [0u8; 30];
            let (code, rank, m, aux, is_fixed) = if let Some(o) = single_outcomes.get(&ti) {
                (o.code.as_slice(), o.rank, o.motor, o.aux, false)
            } else {
                let (pi, rank, m) = v.ok_or("unresolved scored task")?;
                let p = self.paths[pi];
                let code = if p.fixed != 0 {
                    decoded[0] = p.fixed;
                    &decoded[..1]
                } else {
                    decode_into(d, code_tokens, &lookup, p.signature, &mut decoded)
                };
                (code, rank, m, p.aux as usize, p.fixed != 0)
            };
            let shifts = code
                .iter()
                .enumerate()
                .filter(|&(i, c)| {
                    c.is_ascii_uppercase() && (i == 0 || !code[i - 1].is_ascii_uppercase())
                })
                .count();
            let pages = (rank - 1) / 6;
            let sel = usize::from(rank > 1);
            let k = code.len() + shifts + pages + 1;
            let cognitive = fees.surcharge(aux, rank);
            let t = &mut tracks[d.task_lengths[ti].min(5) - 1];
            let w = d.weights[ti];
            let fc = &mut fee_components[d.task_lengths[ti].min(5) - 1];
            for (i, v) in [
                usize::from(aux >= 1),
                usize::from(aux >= 2),
                aux.saturating_sub(2),
                sel,
                rank - 1,
                pages,
            ]
            .into_iter()
            .enumerate()
            {
                fc[i] += w * v as f64;
            }
            t.tasks += 1;
            t.mass += w;
            t.motor += w * m;
            t.cognitive += w * cognitive;
            t.keys += w * k as f64;
            t.selections += w * sel as f64;
            t.aux += w * aux as f64;
            t.length += w * d.task_lengths[ti] as f64;
            if is_fixed {
                t.one_mass += w;
            }
            if options["allOutcomes"].as_bool() == Some(true) {
                details.push(json!([
                    String::from_utf8_lossy(&code),
                    rank,
                    aux,
                    k,
                    m,
                    cognitive,
                    usize::from(is_fixed)
                ]));
            }
            if audit_tasks.contains(&ti) {
                audit.push(json!({"task":ti,"target":d.targets[ti],"outcome":[String::from_utf8_lossy(&code),rank,aux,k,m,cognitive,usize::from(is_fixed)]}));
            }
        }
        drop(keys);
        drop(eligible);
        drop(remaining);
        drop(single_known);
        drop(active);
        drop(next_stage);
        drop(outcomes);
        drop(cache);
        drop(edge_ranks);
        drop(text_rank);
        drop(edge_next);
        drop(signature_bucket);
        drop(live_texts);
        drop(text_cursor);
        drop(owners);
        drop(selected);
        drop(fixed);
        let score = power_score(&tracks, &options["references"])?;
        if !audit_menus.is_empty() {
            return Ok(json!({"id":request["id"],"menus":menu_audit}));
        }
        Ok(
            json!({"id":request["id"],"scheme":d.id,"taskHash":d.task_hash,"algorithm":"progressive","abaSelectable":aba_selectable,"abaOwnership":ownership,"lengthBalance":balanced,"standardFixed":options["standardFixed"].as_bool().unwrap_or(false),"tracks":tracks,"feeComponentOrder":["aux1","aux2","aux3Plus","selection","rejectedCandidates","pageActions"],"feeComponents":fee_components,"score":score,"audit":audit,"allOutcomes":if details.is_empty(){Value::Null}else{json!(details)},"buildSeconds":build_seconds,"seconds":began.elapsed().as_secs_f64(),"profile":{"bucketMs":bucket_ms,"balanceMs":balance_ms,"routeMs":route_ms}}),
        )
    }
}
// Match the production first-ten prefix history for linear main-reading
// single paths. Resolved targets are no longer scored, but remain candidates
// behind the first unresolved character; no full word-prefix menus are built.
fn postpone_singles(ids: &mut [usize], known: &[usize], n: usize) {
    let end = ids.len().min(10);
    let first = ids[..end]
        .iter()
        .copied()
        .find(|&id| known[id] == 0 || known[id] >= n);
    ids[..end].sort_by_key(|&id| {
        if Some(id) == first {
            (0, 0)
        } else if known[id] > 0 && known[id] < n {
            (1, usize::MAX - known[id])
        } else {
            (2, 0)
        }
    });
}
fn postpone_words(ids: &mut [usize], history: &[(usize, usize)]) {
    let known = |id| {
        history
            .iter()
            .rev()
            .find(|&&(text, _)| text == id)
            .map(|&(_, n)| n)
    };
    let end = ids.len().min(10);
    let first = ids[..end].iter().copied().find(|&id| known(id).is_none());
    ids[..end].sort_by_key(|&id| {
        if Some(id) == first {
            (0, 0)
        } else if let Some(n) = known(id) {
            (1, usize::MAX - n)
        } else {
            (2, 0)
        }
    });
}
// The four-initial native stream emits exact four-word matches before its
// predictive long tail. Merge its head with other branches; do not globally
// sort a high-frequency completion ahead of the stream's exact matches.
fn order_predictive_tail(
    ids: &mut [usize],
    lengths: &[usize],
    order: &[usize],
    quality: &[i32],
    weights: &[f64],
    exact_length: usize,
) {
    if !ids.iter().any(|&id| lengths[id] > exact_length)
        || !ids.iter().any(|&id| lengths[id] == exact_length)
    {
        return;
    }
    let mut start = 0;
    while start < ids.len() {
        let mut end = start + 1;
        while end < ids.len() && quality[ids[end]] == quality[ids[start]] {
            end += 1;
        }
        let mut four: Vec<_> = ids[start..end]
            .iter()
            .copied()
            .filter(|&id| lengths[id] >= exact_length)
            .collect();
        if four.iter().any(|&id| lengths[id] > exact_length)
            && four.iter().any(|&id| lengths[id] == exact_length)
        {
            four.sort_by_key(|&id| lengths[id] > exact_length);
            let other: Vec<_> = ids[start..end]
                .iter()
                .copied()
                .filter(|&id| lengths[id] < exact_length)
                .collect();
            let (mut a, mut b) = (0, 0);
            for dest in &mut ids[start..end] {
                if a < four.len()
                    && (b == other.len()
                        || weights[four[a]] > weights[other[b]]
                        || weights[four[a]] == weights[other[b]]
                            && order[four[a]] < order[other[b]])
                {
                    *dest = four[a];
                    a += 1;
                } else {
                    *dest = other[b];
                    b += 1;
                }
            }
        }
        start = end;
    }
}
// Native quality_len/full_input_length, then snow.prepare's filler correction.
fn token_role(token: u8) -> u8 {
    if token >= 156 { 1 } else { (token % 78) / 26 }
}
fn route_credibility(tokens: &[u8], length: usize) -> f64 {
    let mut syllables = 0;
    let mut normal = 0;
    for &t in tokens {
        if token_role(t) == 0 {
            syllables += 1;
        } else if token_role(t) == 1 && syllables <= 3 {
            normal += 1;
        }
    }
    // Native table index stores three syllables; matching the extra tail does
    // not accumulate a fourth abbreviation penalty.
    0.5f64.powi(length.min(3).saturating_sub(normal) as i32)
}
// full_input_length includes physical auxiliary keys; the proxy itself does not.
// This denominator matters when two branch families coexist during extension.
fn route_quality(tokens: &[u8], length: usize, capacity: &str) -> i32 {
    let sounds: Vec<_> = tokens
        .iter()
        .copied()
        .filter(|&t| token_role(t) < 2)
        .collect();
    if sounds.is_empty() {
        return 0;
    }
    let finals = sounds.iter().filter(|&&t| token_role(t) == 1).count();
    if capacity != "21x26" {
        return (2 * finals * 2520 / sounds.len()) as i32;
    }
    let initials = sounds.len() - finals;
    let has_aux = tokens.len() != sounds.len();
    let sbs = tokens
        .iter()
        .take(tokens.len().saturating_sub(1))
        .any(|&t| token_role(t) == 2)
        && initials < length
        && length <= 4;
    let fillers = if sbs {
        length - 1 + length - initials
    } else if initials >= 4 && !has_aux {
        0
    } else {
        initials.saturating_sub(1)
    };
    let normal_delimiters =
        finals - usize::from(sounds.last().is_some_and(|&t| token_role(t) == 1));
    let quality = (2 * finals + normal_delimiters) as f64 / tokens.len() as f64
        - fillers as f64 / sounds.len() as f64;
    (quality * 2520.0).round() as i32
}
fn policy_tokens(d: &Data, policy: &Value) -> Result<Option<(Vec<u8>, Vec<bool>)>, String> {
    if d.word_auxiliary_positions.is_empty() {
        if !policy.is_null() {
            return Err("input does not contain word auxiliary positions".into());
        }
        return Ok(None);
    }
    let c21 = d.capacity == "21x21";
    let defaults = if c21 {
        ["21", "231", "14"]
    } else {
        ["21", "12", "23"]
    };
    let mut positions: [Vec<usize>; 3] = std::array::from_fn(|_| Vec::new());
    for (i, default) in defaults.into_iter().enumerate() {
        let text = policy[format!("word{}", i + 2)]
            .as_str()
            .unwrap_or(default)
            .as_bytes();
        let expected = if c21 && i == 1 { 3 } else { 2 };
        if text.len() != expected
            || text.iter().enumerate().any(|(j, p)| text[..j].contains(p))
            || text.iter().any(|&p| p < b'1' || p > b'1' + (i + 1) as u8)
        {
            return Err("word auxiliary policy requires distinct in-range positions at the capacity's standard suffix length".into());
        }
        positions[i] = text.iter().map(|p| (p - b'1') as usize).collect();
    }
    let mut tokens = d.tokens.clone();
    let mut valid = vec![true; d.signature_offsets.len() - 1];
    for &[signature, main, length, a, b, c, e] in &d.word_auxiliary_positions {
        let s = signature as usize;
        if s >= valid.len() || !(2..=4).contains(&length) {
            return Err("invalid word auxiliary metadata".into());
        }
        let start = d.signature_offsets[s];
        let end = d.signature_offsets[s + 1];
        if main as usize >= end - start
            || end - start - main as usize > positions[length as usize - 2].len()
        {
            return Err("invalid word auxiliary suffix".into());
        }
        let shapes = [a, b, c, e];
        for i in 0..end - start - main as usize {
            let t = shapes[positions[length as usize - 2][i]];
            if t == 255 {
                valid[s] = false;
            } else if !(52..78).contains(&t) {
                return Err("invalid physical shape token".into());
            } else {
                tokens[start + main as usize + i] = t as u8;
            }
        }
    }
    Ok(Some((tokens, valid)))
}
fn decode_into<'a>(
    d: &Data,
    code_tokens: &[u8],
    lookup: &[u8],
    signature: usize,
    output: &'a mut [u8; 30],
) -> &'a [u8] {
    let tokens = &code_tokens[d.signature_offsets[signature]..d.signature_offsets[signature + 1]];
    for (i, &t) in tokens.iter().enumerate() {
        output[i] = lookup[t as usize];
    }
    &output[..tokens.len()]
}
fn key_at(key: Key, i: usize) -> u8 {
    let bit = i * 6;
    let word = bit / 64;
    let shift = bit % 64;
    let mut v = key.0[word] >> shift;
    if shift > 58 {
        v |= key.0[word + 1] << (64 - shift);
    }
    (v & 63) as u8
}
fn explicit_long_code(key: Key, n: usize, capacity: &str) -> bool {
    capacity == "21x26"
        && n >= 5
        && (0..4).all(|i| key_at(key, i) < 26)
        && (4..n).all(|i| key_at(key, i) >= 26)
}
// Match the native reading-chunk merger: selecting a greater head swaps the
// chunks, so later equal-weight candidates inherit that permutation.
fn native_reading_merge(
    ids: &mut Vec<usize>,
    quality: &[i32],
    weight: &[f64],
    reading: &[usize],
    order: &[usize],
) {
    let mut start = 0;
    while start < ids.len() {
        let mut end = start + 1;
        while end < ids.len() && quality[ids[end]] == quality[ids[start]] {
            end += 1;
        }
        if ids[start..end]
            .windows(2)
            .any(|p| weight[p[0]] == weight[p[1]])
        {
            let mut chunks: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
            for &id in &ids[start..end] {
                chunks.entry(reading[id]).or_default().push(id);
            }
            let mut chunks: Vec<_> = chunks
                .into_values()
                .map(|mut c| {
                    c.sort_by(|&a, &b| {
                        weight[b]
                            .total_cmp(&weight[a])
                            .then(order[a].cmp(&order[b]))
                    });
                    (c, 0usize)
                })
                .collect();
            let mut cursor = 0;
            for dest in &mut ids[start..end] {
                for j in cursor + 1..chunks.len() {
                    if weight[chunks[j].0[chunks[j].1]] > weight[chunks[cursor].0[chunks[cursor].1]]
                    {
                        chunks.swap(cursor, j);
                    }
                }
                let (chunk, pos) = &mut chunks[cursor];
                *dest = chunk[*pos];
                *pos += 1;
                if *pos == chunk.len() {
                    cursor += 1;
                }
            }
        }
        start = end;
    }
}

// Reproduce whole-reading stream order before shape filtering. Keep other
// word lengths in their original slots so mixed-length page rules stay intact.
fn merge_pair_readings(
    ids: &mut Vec<usize>,
    lengths: &[usize],
    quality: &[i32],
    weight: &[f64],
    reading: &[usize],
    order: &[usize],
) -> bool {
    let mut previous = None;
    let tied = ids
        .iter()
        .copied()
        .filter(|&id| lengths[id] == 2)
        .any(|id| {
            let equal = previous
                .is_some_and(|p: usize| quality[p] == quality[id] && weight[p] == weight[id]);
            previous = Some(id);
            equal
        });
    if !tied {
        return false;
    }
    let mut pairs: Vec<_> = ids.iter().copied().filter(|&id| lengths[id] == 2).collect();
    native_reading_merge(&mut pairs, quality, weight, reading, order);
    let mut stream = pairs.into_iter();
    for id in ids {
        if lengths[*id] == 2 {
            *id = stream.next().unwrap();
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pair_stream_tie_order_survives_shape_filter_and_prefix_postpone() {
        // Two readings: stream 0 has a tied item, stream 1 has a greater head
        // followed by another tied item. IDs are abstract, not word-specific.
        let mut ids = vec![2, 0, 1, 3];
        merge_pair_readings(
            &mut ids,
            &[2, 2, 2, 4],
            &[0; 4],
            &[9999.0, 9999.0, 16280.0, 100.0],
            &[0, 1, 1, 2],
            &[0, 1, 2, 3],
        );
        assert_eq!(ids, vec![2, 1, 0, 3]);
        let mut shape = ids[..3].to_vec();
        postpone_words(&mut shape, &[(2, 4)]);
        assert_eq!(shape, vec![1, 2, 0]);
        let mut untouched = vec![0, 3, 2, 1];
        merge_pair_readings(
            &mut untouched,
            &[2, 2, 2, 4],
            &[0; 4],
            &[9.0, 8.0, 7.0, 6.0],
            &[0, 1, 1, 2],
            &[0, 1, 2, 3],
        );
        assert_eq!(untouched, vec![0, 3, 2, 1]);
    }
    #[test]
    fn auxiliary_policy_2121_preserves_three_distinct_word3_positions() {
        let mut d: Data = serde_json::from_value(json!({
            "version":1,"id":"policy-2121","capacity":"21x21","taskHash":"test",
            "signatureOffsets":[0,6,12,18],"tokens":[0,1,2,52,56,60,0,156,1,156,52,56,0,1,2,3,52,64],
            "competitorOffsets":[0,0,0,0],"competitorIds":[],"order":[],"lengths":[],
            "taskOffsets":[0],"routeIds":[],"routeAux":[],"targets":[],"weights":[],"taskLengths":[],"taskFixed":[],"fixed":[],
            "wordAuxiliaryPositions":[[0,3,3,52,56,60,255],[1,4,2,52,56,255,255],[2,4,4,52,56,60,64]]
        })).unwrap();
        let (tokens, valid) = policy_tokens(&d, &Value::Null).unwrap().unwrap();
        assert_eq!(&tokens[..3], &[0, 1, 2]);
        assert_eq!(&tokens[3..6], &[56, 60, 52]);
        assert_eq!(&tokens[10..12], &[56, 52]);
        assert_eq!(&tokens[16..18], &[52, 64]);
        assert_eq!(valid, vec![true, true, true]);
        let (tokens, _) = policy_tokens(&d, &json!({"word3":"123"})).unwrap().unwrap();
        assert_eq!(&tokens[3..6], &[52, 56, 60]);
        for invalid in ["12", "112", "412", "1234"] {
            assert!(policy_tokens(&d, &json!({"word3":invalid})).is_err());
        }
        d.word_auxiliary_positions[0][4] = 255;
        let (_, valid) = policy_tokens(&d, &Value::Null).unwrap().unwrap();
        assert_eq!(valid, vec![false, true, true]);
    }
    #[test]
    fn auxiliary_policy_reorders_only_the_word_suffix_and_rejects_missing_shapes() {
        let d: Data = serde_json::from_value(json!({
            "version":1,"id":"policy-test","capacity":"21x26","taskHash":"test",
            "signatureOffsets":[0,6,12],"tokens":[0,156,1,156,52,56,0,1,2,156,52,56],
            "competitorOffsets":[0,0,0],"competitorIds":[],"order":[],"lengths":[],
            "taskOffsets":[0],"routeIds":[],"routeAux":[],"targets":[],"weights":[],"taskLengths":[],"taskFixed":[],"fixed":[],
            "wordAuxiliaryPositions":[[0,4,2,52,56,255,255],[1,4,3,52,56,255,255]]
        })).unwrap();
        let (tokens, valid) = policy_tokens(&d, &json!({"word2":"21","word3":"12","word4":"23"}))
            .unwrap()
            .unwrap();
        assert_eq!(&tokens[..4], &d.tokens[..4]);
        assert_eq!(&tokens[4..6], &[56, 52]);
        assert_eq!(&tokens[10..], &[52, 56]);
        assert_eq!(valid, vec![true, true]);
        let (_, valid) = policy_tokens(&d, &json!({"word3":"31"})).unwrap().unwrap();
        assert_eq!(valid, vec![true, false]);
        assert!(policy_tokens(&d, &json!({"word2":"11"})).is_err());
        assert!(policy_tokens(&d, &json!({"word3":"41"})).is_err());
    }
    #[test]
    fn atomic_rhyme_final_namespace_preserves_quality_and_credibility() {
        for final_token in 156..210 {
            assert_eq!(token_role(final_token), 1);
            assert_eq!(
                route_quality(&[0, final_token, 1, final_token, 52], 2, "21x26"),
                route_quality(&[0, 26, 1, 26, 52], 2, "21x26")
            );
            assert_eq!(
                route_credibility(&[0, 1, 2, final_token], 3),
                route_credibility(&[0, 1, 2, 26], 3)
            );
        }
        for t in 0..156 {
            assert_eq!(token_role(t), (t % 78) / 26);
        }
    }
    #[test]
    fn equal_heads_inherit_native_chunk_permutation_before_auxiliary_filtering() {
        let mut ids = vec![4, 0, 2, 1, 3, 5];
        native_reading_merge(
            &mut ids,
            &[0; 6],
            &[3.0, 1.0, 2.0, 1.0, 4.0, 1.0],
            &[0, 0, 1, 1, 2, 2],
            &[0, 1, 2, 3, 4, 5],
        );
        assert_eq!(ids, vec![4, 0, 2, 3, 5, 1]);
    }
    #[test]
    fn query_time_tone_gates_do_not_inherit_the_shape_filters_tie_permutation() {
        let weight = [3.0, 1.0, 2.0, 1.0, 4.0, 1.0];
        let reading = [0, 0, 1, 1, 2, 2];
        let order = [0, 1, 2, 3, 4, 5];
        let mut bare = vec![4, 0, 2, 1, 3, 5];
        native_reading_merge(&mut bare, &[0; 6], &weight, &reading, &order);
        let shape: Vec<_> = bare
            .into_iter()
            .filter(|id| [1, 3, 5].contains(id))
            .collect();
        let mut tone = vec![1, 3, 5];
        native_reading_merge(&mut tone, &[0; 6], &weight, &reading, &order);
        assert_eq!(shape, vec![3, 5, 1]);
        assert_eq!(tone, vec![1, 3, 5]);
    }
    #[test]
    fn exact_five_syllables_precede_higher_frequency_completions() {
        let mut ids = vec![1, 0, 2];
        order_predictive_tail(
            &mut ids,
            &[5, 7, 5],
            &[0, 1, 2],
            &[0; 3],
            &[3.0, 5.0, 1.0],
            5,
        );
        assert_eq!(ids, vec![0, 2, 1]);
    }
    #[test]
    fn explicit_long_initials_bypass_auxiliary_history_only_in_21x26() {
        assert!(explicit_long_code(Key::new(b"abcdEF"), 6, "21x26"));
        assert!(!explicit_long_code(Key::new(b"abcdEF"), 6, "21x21"));
        assert!(!explicit_long_code(Key::new(b"abcdue"), 6, "21x26"));
        assert!(!explicit_long_code(Key::new(b"abcd"), 4, "21x26"));
    }
    #[test]
    fn branch_quality_accounts_for_physical_length_and_proxy_delimiters() {
        assert_eq!(route_quality(&[0, 26, 1, 27], 2, "21x26"), 2520);
        assert_eq!(route_quality(&[0, 26, 1], 2, "21x26"), 1680);
        assert_eq!(route_quality(&[0, 1, 2, 28], 3, "21x26"), 0);
        assert_eq!(route_quality(&[0, 1, 2, 3], 4, "21x26"), 0);
        assert_eq!(route_quality(&[0, 26, 1, 27, 52], 2, "21x26"), 1890);
    }
    #[test]
    fn word_history_uses_each_physical_prefix_and_keeps_later_first_choice_ahead() {
        let mut ids: Vec<_> = (0..12).collect();
        postpone_words(&mut ids, &[(0, 3), (2, 4), (0, 5), (10, 4)]);
        assert_eq!(ids, vec![1, 0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
        let mut other_branch = vec![0, 1, 2];
        postpone_words(&mut other_branch, &[(2, 3)]);
        assert_eq!(other_branch, vec![0, 2, 1]);
    }
    #[test]
    fn predictive_tail_waits_for_exact_matches_in_its_own_stream() {
        let mut ids = vec![0, 1, 2, 3, 4];
        order_predictive_tail(
            &mut ids,
            &[5, 3, 4, 3, 4],
            &[0, 1, 2, 3, 4],
            &[0; 5],
            &[5.0, 4.0, 3.0, 2.0, 1.0],
            4,
        );
        assert_eq!(ids, vec![1, 2, 3, 4, 0]);
    }
    #[test]
    fn single_prefix_history_keeps_resolved_candidates_in_the_first_ten() {
        let mut ids: Vec<_> = (0..12).collect();
        let mut known = vec![0; 12];
        known[0] = 2;
        known[1] = 3;
        known[4] = 2;
        known[10] = 3;
        postpone_singles(&mut ids, &known, 4);
        assert_eq!(ids, vec![2, 1, 0, 4, 3, 5, 6, 7, 8, 9, 10, 11]);
        let mut same = vec![0, 1, 2];
        postpone_singles(&mut same, &known, 2);
        assert_eq!(same, vec![0, 1, 2]);
    }
    #[test]
    fn packed_keys_preserve_case_and_all_word_boundaries() {
        for n in 1..=30 {
            let code: Vec<_> = (0..n)
                .map(|i| {
                    if i % 3 == 0 {
                        b'A' + (i % 26) as u8
                    } else {
                        b'a' + (i % 26) as u8
                    }
                })
                .collect();
            let key = Key::new(&code);
            for (i, &c) in code.iter().enumerate() {
                assert_eq!(
                    key_at(key, i),
                    if c.is_ascii_uppercase() {
                        c - b'A' + 26
                    } else {
                        c - b'a'
                    }
                );
            }
            assert_ne!(key, Key::new(&code[..n - 1]));
            let lookup: Vec<_> = (b'a'..=b'z').chain(b'A'..=b'Z').collect();
            let tokens: Vec<_> = code
                .iter()
                .map(|&c| {
                    if c.is_ascii_uppercase() {
                        c - b'A' + 26
                    } else {
                        c - b'a'
                    }
                })
                .collect();
            assert_eq!(key, Key::mapped(&tokens, &lookup));
        }
    }
    #[test]
    fn page_balance_matches_javascript_golden() {
        let mut seed = 0x61ffu32;
        let mut next = || {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            seed
        };
        let mut hash = 2166136261u32;
        for _ in 0..399 {
            let n = 1 + (next() % 400) as usize;
            let lengths: Vec<_> = (0..n).map(|_| 1 + (next() % 8) as usize).collect();
            let mut rows: Vec<_> = (0..n).collect();
            for i in (1..n).rev() {
                let j = next() as usize % (i + 1);
                rows.swap(i, j);
            }
            for id in balance(rows, &lengths) {
                hash = (hash ^ ((id + 1) as u32)).wrapping_mul(16777619);
            }
            hash = (hash ^ 0xffffffff).wrapping_mul(16777619);
        }
        assert_eq!(hash, 0xf88fe8cd);
    }
}
