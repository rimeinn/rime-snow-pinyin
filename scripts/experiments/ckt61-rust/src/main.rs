//! CKT 6.1 search approximations; JSONL resident worker.
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::{self, BufRead, Write},
    time::Instant,
};
mod progressive;
mod single;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Data {
    version: u32,
    id: String,
    capacity: String,
    task_hash: String,
    signature_offsets: Vec<usize>,
    tokens: Vec<u8>,
    competitor_offsets: Vec<usize>,
    competitor_ids: Vec<usize>,
    order: Vec<usize>,
    #[serde(default)]
    priority_weights: Vec<f64>,
    #[serde(default)]
    competition_weights: Vec<f64>,
    #[serde(default)]
    competition_readings: Vec<usize>,
    #[serde(default)]
    competition_orders: Vec<usize>,
    lengths: Vec<usize>,
    task_offsets: Vec<usize>,
    route_ids: Vec<usize>,
    route_aux: Vec<u8>,
    targets: Vec<usize>,
    weights: Vec<f64>,
    task_lengths: Vec<usize>,
    task_fixed: Vec<u8>,
    fixed: Vec<(String, usize)>,
    #[serde(default)]
    aba_prefix_ids: Vec<usize>,
    #[serde(default)]
    aba_owners: Vec<(usize, Option<Vec<u8>>)>,
    #[serde(default)]
    standard_fixed: Vec<(Vec<u8>, usize)>,
    #[serde(default)]
    single_lexicon: Option<single::Lexicon>,
    // Research-only: signature, main length, word length, four physical first-shape tokens.
    #[serde(default)]
    word_auxiliary_positions: Vec<[u32; 7]>,
}
#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Track {
    mass: f64,
    tasks: usize,
    motor: f64,
    cognitive: f64,
    keys: f64,
    selections: f64,
    aux: f64,
    length: f64,
    one_mass: f64,
}

// Match 5.2 completion surcharges: each allowance covers the whole action.
struct CompletionFees {
    aux: [f64; 3],
    selection: f64,
    scan: f64,
    page: f64,
    action: f64,
}
impl CompletionFees {
    fn new(options: &Value) -> Result<Self, String> {
        let read = |name: &str, default: f64| -> Result<f64, String> {
            let value = options[name].as_f64().unwrap_or(default);
            if value.is_finite() && value >= 0.0 {
                Ok(value)
            } else {
                Err(format!("invalid completion fee {name}"))
            }
        };
        Ok(Self {
            aux: [
                read("firstAuxMs", 300.0)?,
                read("secondAuxMs", 300.0)?,
                read("thirdAuxMs", 300.0)?,
            ],
            selection: read("selectionDecisionMs", 600.0)?,
            scan: read("candidateScanMs", 50.0)?,
            page: read("pageActionMs", 300.0)?,
            action: read("selectionActionMs", 0.0)?,
        })
    }
    fn surcharge(&self, aux: usize, rank: usize) -> f64 {
        let a = if self.aux[0] == self.aux[1] && self.aux[1] == self.aux[2] {
            aux as f64 * self.aux[0]
        } else {
            (if aux > 0 { self.aux[0] } else { 0.0 })
                + (if aux >= 2 { self.aux[1] } else { 0.0 })
                + aux.saturating_sub(2) as f64 * self.aux[2]
        };
        a + if rank > 1 {
            self.selection + (rank - 1) as f64 * self.scan + ((rank - 1) / 6) as f64 * self.page
        } else {
            0.0
        }
    }
}

fn power_score(tracks: &[Track; 5], references: &Value) -> Result<Option<f64>, String> {
    if references.is_null() {
        return Ok(None);
    }
    let read = |v: &Value| -> Result<Vec<f64>, String> {
        let a = v.as_array().ok_or("expected five costs")?;
        if a.len() != 5 {
            return Err("expected five costs".into());
        }
        a.iter()
            .map(|x| {
                x.as_f64()
                    .filter(|v| v.is_finite() && *v >= 0.0)
                    .ok_or("invalid cost".into())
            })
            .collect()
    };
    let q = read(&references["q"])?;
    if (q.iter().sum::<f64>() - 1.0).abs() > 1e-10 {
        return Err("invalid profile".into());
    }
    let a = read(&references["costs"]["classic-shape"])?;
    let b = read(&references["costs"]["classic-tone"])?;
    if a.iter().chain(&b).any(|v| *v <= 0.0) {
        return Err("nonpositive reference".into());
    }
    let base: Vec<_> = (0..5).map(|i| (a[i] + b[i]) / 2.0).collect();
    let raw = |row: &[f64]| {
        (0..5)
            .map(|i| q[i] * (row[i] / base[i]).powi(4))
            .sum::<f64>()
            .powf(0.25)
    };
    let candidate: Vec<_> = tracks
        .iter()
        .map(|t| (t.motor + t.cognitive) / t.mass)
        .collect();
    Ok(Some(10.0 * raw(&candidate) / ((raw(&a) + raw(&b)) / 2.0)))
}

#[cfg(windows)]
fn memory() -> Value {
    #[repr(C)]
    #[derive(Default)]
    struct Counters {
        cb: u32,
        faults: u32,
        peak: usize,
        working: usize,
        pool_peak: usize,
        pool: usize,
        nonpool_peak: usize,
        nonpool: usize,
        pagefile: usize,
        peak_pagefile: usize,
    }
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetCurrentProcess() -> *mut std::ffi::c_void;
    }
    #[link(name = "psapi")]
    unsafe extern "system" {
        fn GetProcessMemoryInfo(
            process: *mut std::ffi::c_void,
            counters: *mut Counters,
            size: u32,
        ) -> i32;
    }
    let mut c = Counters::default();
    c.cb = std::mem::size_of::<Counters>() as u32;
    if unsafe {
        GetProcessMemoryInfo(
            GetCurrentProcess(),
            &mut c,
            std::mem::size_of::<Counters>() as u32,
        )
    } == 0
    {
        return Value::Null;
    }
    json!({"retainedMiB":c.working as f64/1048576.0,"peakMiB":c.peak as f64/1048576.0})
}
#[cfg(not(windows))]
fn memory() -> Value {
    Value::Null
}

struct Motor {
    size: usize,
    index: [usize; 128],
    timing: Vec<Vec<f32>>,
    errors: Vec<Vec<f32>>,
    recovery: f64,
}
impl Motor {
    fn new(snapshot: &Value, profile: &Value) -> Self {
        let keys = snapshot["keys"].as_str().unwrap();
        let mut index = [usize::MAX; 128];
        for (i, k) in keys.bytes().enumerate() {
            index[k as usize] = i;
            index[k.to_ascii_lowercase() as usize] = i;
        }
        let decode = |spec: &Value| {
            STANDARD
                .decode(spec["base64"].as_str().unwrap())
                .unwrap()
                .chunks_exact(4)
                .map(|v| f32::from_le_bytes(v.try_into().unwrap()))
                .collect()
        };
        let roles = ["L2i1", "L3i1", "L3i2", "L4i1", "L4i2", "L4i3"];
        Self {
            size: keys.len(),
            index,
            timing: roles
                .iter()
                .map(|r| decode(&snapshot["tables"][r]))
                .collect(),
            errors: roles
                .iter()
                .map(|r| decode(&profile["errorTables"][r]))
                .collect(),
            recovery: profile["errorRecoveryMs"].as_f64().unwrap(),
        }
    }
    fn at(&self, t: &[f32], code: &[u8], start: usize, n: usize) -> f64 {
        let offset = code[start..start + n]
            .iter()
            .fold(0, |v, k| v * self.size + self.index[*k as usize]);
        t[offset] as f64
    }
    fn probabilities(&self, code: &[u8], start: usize, n: usize) -> Vec<f64> {
        let a = |r: usize, s, l| self.at(&self.errors[r], code, s, l);
        match n {
            2 => vec![a(0, start, 2)],
            3 => vec![a(1, start, 3), a(2, start, 3)],
            _ => vec![a(3, start, 3), a(4, start, 4), a(5, start + 1, 3)],
        }
    }
    fn cost(&self, code: &[u8]) -> f64 {
        let n = code.len();
        if n < 2 {
            return 0.0;
        }
        let a = |r: usize, s, l| self.at(&self.timing[r], code, s, l);
        if n == 2 {
            return a(0, 0, 2);
        }
        if n == 3 {
            return a(1, 0, 3) + a(2, 0, 3);
        }
        let mut base = a(3, 0, 3) + a(5, n - 3, 3);
        for i in 0..=n - 4 {
            base += a(4, i, 4);
        }
        if n == 4 {
            return base;
        }
        let e = |r: usize, s, l| self.at(&self.errors[r], code, s, l);
        let mut old = e(3, 0, 3) + e(5, n - 3, 3);
        for i in 0..=n - 4 {
            old += e(4, i, 4);
        }
        let (mut success, mut sum) = (1.0, 0.0);
        for p in self.probabilities(code, 0, 4) {
            success *= 1.0 - p;
            sum += p;
        }
        let mut tail = 1.0;
        for i in (3..n - 1).step_by(3) {
            let mut q = 1.0;
            for p in self.probabilities(code, i, 4.min(n - i)) {
                q *= 1.0 - p;
            }
            tail *= q;
        }
        base + self.recovery * (sum + success * (1.0 - tail) - old)
    }
}

fn balance(rows: Vec<usize>, lengths: &[usize]) -> Vec<usize> {
    // With at most one word-length group, the production page algorithm has
    // no overrepresented group it can displace. Order is unchanged.
    let mut groups = 0u8;
    for &id in &rows {
        groups |= match lengths[id] {
            2 => 1,
            3 => 2,
            4.. => 4,
            _ => 0,
        };
        if groups.count_ones() > 1 {
            break;
        }
    }
    if groups.count_ones() <= 1 {
        return rows;
    }
    let mut result = Vec::with_capacity(rows.len());
    for chunk in rows.chunks(120) {
        let mut rest = chunk.to_vec();
        while !rest.is_empty() {
            let count = rest.len();
            let size = 6.min(count);
            let groups: Vec<_> = rest
                .iter()
                .map(|&id| match lengths[id] {
                    2 => 0,
                    3 => 1,
                    4.. => 2,
                    _ => 3,
                })
                .collect();
            let (mut available, mut have, mut targets) = ([0usize; 3], [0usize; 3], [0usize; 3]);
            let mut selected = vec![false; count];
            for i in 0..count {
                let g = groups[i];
                if g < 3 {
                    available[g] += 1;
                }
                if i < size {
                    selected[i] = true;
                    if g < 3 {
                        have[g] += 1;
                    }
                }
            }
            for _ in 0..size.min(available.iter().sum()) {
                if let Some(g) = (0..3)
                    .filter(|&g| targets[g] < available[g])
                    .min_by_key(|&g| targets[g])
                {
                    targets[g] += 1;
                }
            }
            for g in 0..3 {
                while have[g] < targets[g] {
                    let Some(replacement) = (size..count).find(|&i| !selected[i] && groups[i] == g)
                    else {
                        break;
                    };
                    let Some(displaced) = (0..size).rev().find(|&i| {
                        selected[i] && groups[i] < 3 && have[groups[i]] > targets[groups[i]]
                    }) else {
                        break;
                    };
                    selected[displaced] = false;
                    selected[replacement] = true;
                    have[groups[displaced]] -= 1;
                    have[g] += 1;
                }
            }
            let mut next = Vec::new();
            for i in 0..count {
                if selected[i] {
                    result.push(rest[i]);
                } else {
                    next.push(rest[i]);
                }
            }
            rest = next;
        }
    }
    result
}
fn postpone(values: Vec<usize>, known: &HashMap<usize, usize>, owner: Option<usize>) -> Vec<usize> {
    let head = &values[..10.min(values.len())];
    let mut pinned = Vec::new();
    let mut regular = Vec::new();
    let mut prior = Vec::new();
    for &id in head {
        if Some(id) == owner {
            pinned.push(id);
        } else if known.contains_key(&id) {
            prior.push(id);
        } else {
            regular.push(id);
        }
    }
    prior.sort_by_key(|id| std::cmp::Reverse(known[id]));
    pinned.extend(regular.iter().take(1));
    pinned.extend(prior);
    pinned.extend(regular.iter().skip(1));
    pinned.extend(&values[head.len()..]);
    pinned
}
struct Menus<'a> {
    data: &'a Data,
    buckets: HashMap<Vec<u8>, Vec<usize>>,
    fixed: HashMap<Vec<u8>, usize>,
    cache: HashMap<Vec<u8>, Vec<usize>>,
    aba_codes: HashSet<Vec<u8>>,
    aba_owners: HashMap<usize, Option<Vec<u8>>>,
    aba_selected: HashMap<Vec<u8>, usize>,
    profiling: bool,
    base_ms: f64,
    prefix_ms: f64,
    aba_ms: f64,
}
impl Menus<'_> {
    fn protect(&self, mut values: Vec<usize>, code: &[u8]) -> Vec<usize> {
        let blocked = |id: usize| {
            if let Some(&owner) = self.aba_selected.get(code) {
                owner != id
            } else {
                self.aba_owners
                    .get(&id)
                    .is_some_and(|v| v.as_deref() != Some(code))
            }
        };
        if values.first().is_some_and(|&id| blocked(id)) {
            if let Some(i) = values.iter().position(|&id| !blocked(id)) {
                let id = values.remove(i);
                values.insert(0, id);
            }
        }
        values
    }
    fn ensure(&mut self, code: &[u8]) {
        if self.cache.contains_key(code) {
            return;
        }
        let began = self.profiling.then(Instant::now);
        let is_aba = self.aba_codes.contains(code);
        let d = self.data;
        let mut values = Vec::new();
        if let Some(signatures) = self.buckets.get(code) {
            for &s in signatures {
                values.extend_from_slice(
                    &d.competitor_ids[d.competitor_offsets[s]..d.competitor_offsets[s + 1]],
                );
            }
        }
        let owner = self.fixed.get(code).copied();
        if values.len() <= 1 && owner.is_none() {
            self.cache.insert(code.to_vec(), values);
            if let Some(t) = began {
                self.base_ms += t.elapsed().as_secs_f64() * 1000.0;
            }
            return;
        }
        values.sort_unstable_by_key(|&id| d.order[id]);
        values.dedup();
        if is_aba {
            values = self.protect(values, code);
        }
        if d.capacity == "21x26" && code.len() >= 4 && code.iter().all(u8::is_ascii_lowercase) {
            values = balance(values, &d.lengths);
        }
        if let Some(id) = owner {
            values.retain(|&v| v != id);
            values.insert(0, id);
        }
        let mut known = HashMap::new();
        if let Some(t) = began {
            self.base_ms += t.elapsed().as_secs_f64() * 1000.0;
        }
        let prefix_began = self.profiling.then(Instant::now);
        let mut nested = 0.0;
        if !(code.len() >= 5 && code.iter().any(u8::is_ascii_uppercase)) {
            for n in 1..code.len() {
                let prefix = &code[..n];
                if !self.buckets.contains_key(prefix) {
                    continue;
                }
                let t = self.profiling.then(Instant::now);
                self.ensure(prefix);
                if let Some(t) = t {
                    nested += t.elapsed().as_secs_f64() * 1000.0;
                }
                if let Some(&first) = self.cache[prefix].first() {
                    known.insert(first, n);
                }
            }
        }
        let mut result = postpone(values, &known, owner);
        if is_aba {
            result = self.protect(result, code);
        }
        self.cache.insert(code.to_vec(), result);
        if let Some(t) = prefix_began {
            self.prefix_ms += t.elapsed().as_secs_f64() * 1000.0 - nested;
        }
        if is_aba {
            if let Some(t) = began {
                self.aba_ms += t.elapsed().as_secs_f64() * 1000.0;
            }
        }
    }
    fn rank(&mut self, code: &[u8], target: usize) -> usize {
        self.ensure(code);
        self.cache[code]
            .iter()
            .position(|&id| id == target)
            .map_or(0, |i| i + 1)
    }
}
struct Worker {
    data: Data,
    motor: Motor,
    long: Vec<bool>,
    long_rank: Vec<usize>,
    progressive: progressive::Prepared,
}
impl Worker {
    fn new(data: Data, motor: Motor) -> Self {
        assert_eq!(data.version, 2);
        let long: Vec<_> = data
            .signature_offsets
            .windows(2)
            .map(|r| {
                let t = &data.tokens[r[0]..r[1]];
                t.len() >= 5 && t[4] >= 78 && t.iter().all(|v| v % 78 < 26)
            })
            .collect();
        let mut long_rank = vec![0; data.route_ids.len()];
        for ti in 0..data.targets.len() {
            for ri in data.task_offsets[ti]..data.task_offsets[ti + 1] {
                let s = data.route_ids[ri];
                if !long[s] {
                    continue;
                }
                let ids = &data.competitor_ids
                    [data.competitor_offsets[s]..data.competitor_offsets[s + 1]];
                let target = data.targets[ti];
                if ids.contains(&target) {
                    long_rank[ri] = 1 + ids
                        .iter()
                        .filter(|&&id| data.order[id] < data.order[target])
                        .count();
                }
            }
        }
        let progressive = progressive::Prepared::new(&data);
        Self {
            data,
            motor,
            long,
            long_rank,
            progressive,
        }
    }
    fn score(&self, request: &Value) -> Result<Value, String> {
        if request["options"]["algorithm"].as_str() == Some("progressive") {
            return self.progressive.score(&self.data, &self.motor, request);
        }
        let start = Instant::now();
        let d = &self.data;
        let initial = request["layout"]["initial"]
            .as_str()
            .ok_or("missing initial")?
            .as_bytes();
        let final_keys = request["layout"]["final"]
            .as_str()
            .ok_or("missing final")?
            .as_bytes();
        for v in [initial, final_keys] {
            if v.len() != 26 || !v.iter().all(u8::is_ascii_lowercase) {
                return Err("layout must have 26 lowercase keys per role".into());
            }
        }
        let options = &request["options"];
        let fees = CompletionFees::new(options)?;
        if options["legacyEngineering"].as_bool() == Some(true) {
            return Err("legacyEngineering unsupported; use search contract".into());
        }
        let shift_ms = options["shiftRunMs"].as_f64().unwrap_or(0.0);
        let first_key_ms = options["firstKeyMs"].as_f64().unwrap_or(120.0);
        if !first_key_ms.is_finite() || first_key_ms < 0.0 {
            return Err("invalid first-key cost".into());
        }
        if !shift_ms.is_finite() || shift_ms < 0.0 {
            return Err("invalid shift cost".into());
        }
        let mut seen = [false; 26];
        for &k in initial {
            seen[(k - b'a') as usize] = true;
        }
        let reuse = seen.iter().all(|v| *v) && options["forceRebuildLong"].as_bool() != Some(true);
        let mut lookup = Vec::from(initial);
        lookup.extend(final_keys);
        lookup.extend(b'a'..=b'z');
        lookup.extend(lookup.clone().iter().map(u8::to_ascii_uppercase));
        let decode = |s: usize| {
            d.tokens[d.signature_offsets[s]..d.signature_offsets[s + 1]]
                .iter()
                .map(|&t| lookup[t as usize])
                .collect::<Vec<_>>()
        };
        let mut codes = vec![Vec::new(); self.long.len()];
        let mut buckets: HashMap<Vec<u8>, Vec<usize>> = HashMap::new();
        let aba_ids: HashSet<_> = d.aba_prefix_ids.iter().copied().collect();
        let mut aba_codes = HashSet::new();
        for s in 0..codes.len() {
            if reuse && self.long[s] {
                continue;
            }
            codes[s] = decode(s);
            if aba_ids.contains(&s) {
                let c = &codes[s];
                if options["disableAba"].as_bool() == Some(true)
                    || c.len() != 3
                    || b"aeuio".contains(&c[0])
                    || !b"aeuio".contains(&c[1])
                    || b"aeuio".contains(&c[2])
                {
                    continue;
                }
                aba_codes.insert(c.clone());
            }
            buckets.entry(codes[s].clone()).or_default().push(s);
        }
        let mut menus = Menus {
            data: d,
            buckets,
            fixed: d
                .fixed
                .iter()
                .map(|(k, id)| (k.as_bytes().to_vec(), *id))
                .collect(),
            cache: HashMap::new(),
            aba_codes,
            aba_owners: d
                .aba_owners
                .iter()
                .map(|(id, t)| {
                    (
                        *id,
                        t.as_ref()
                            .map(|t| t.iter().map(|&v| lookup[v as usize]).collect()),
                    )
                })
                .collect(),
            aba_selected: d
                .aba_owners
                .iter()
                .filter_map(|(id, t)| {
                    t.as_ref()
                        .map(|t| (t.iter().map(|&v| lookup[v as usize]).collect(), *id))
                })
                .collect(),
            profiling: options["profile"].as_bool() == Some(true),
            base_ms: 0.0,
            prefix_ms: 0.0,
            aba_ms: 0.0,
        };
        if options["standardFixed"].as_bool() == Some(true) {
            for (tokens, id) in &d.standard_fixed {
                let code = tokens
                    .iter()
                    .map(|&v| lookup[v as usize])
                    .collect::<Vec<_>>();
                menus.fixed.entry(code).or_insert(*id);
            }
        }
        let build_seconds = start.elapsed().as_secs_f64();
        let mut tracks: [Track; 5] = std::array::from_fn(|_| Track::default());
        let mut ranks = vec![0; d.route_ids.len()];
        let mut cache: HashMap<Vec<u8>, f64> = HashMap::new();
        let shifts = |code: &[u8]| {
            code.iter()
                .enumerate()
                .filter(|&(i, k)| {
                    k.is_ascii_uppercase() && (i == 0 || !code[i - 1].is_ascii_uppercase())
                })
                .count()
        };
        for ti in 0..d.targets.len() {
            let mut min_select = usize::MAX;
            let mut min_keys = usize::MAX;
            if d.task_fixed[ti] != 0 {
                min_select = 0;
                min_keys = 2;
            }
            for ri in d.task_offsets[ti]..d.task_offsets[ti + 1] {
                let s = d.route_ids[ri];
                if codes[s].is_empty() {
                    codes[s] = decode(s);
                }
                let code = &codes[s];
                let rank = if reuse && self.long[s] {
                    self.long_rank[ri]
                } else {
                    menus.rank(code, d.targets[ti])
                };
                ranks[ri] = rank;
                if rank == 0 {
                    continue;
                }
                let sel = usize::from(rank > 1);
                let keys = code.len() + shifts(code) + (rank - 1) / 6 + 1;
                if (sel, keys) < (min_select, min_keys) {
                    min_select = sel;
                    min_keys = keys;
                }
            }
            let (mut best_motor, mut best_code, mut best_aux, mut best_rank, mut best_fixed) =
                (f64::INFINITY, Vec::new(), 0u8, 1usize, false);
            if d.task_fixed[ti] != 0 && min_select == 0 && min_keys == 2 {
                best_motor = first_key_ms;
                best_code = vec![d.task_fixed[ti]];
                best_fixed = true;
            }
            for ri in d.task_offsets[ti]..d.task_offsets[ti + 1] {
                let rank = ranks[ri];
                if rank == 0 {
                    continue;
                }
                let s = d.route_ids[ri];
                let code = &codes[s];
                let sel = usize::from(rank > 1);
                let pages = (rank - 1) / 6;
                let shift = shifts(code);
                if sel != min_select || code.len() + shift + pages + 1 != min_keys {
                    continue;
                }
                let physical: Vec<_> = code.iter().map(u8::to_ascii_uppercase).collect();
                let interval = *cache
                    .entry(physical)
                    .or_insert_with(|| self.motor.cost(code));
                let motor = interval
                    + first_key_ms
                    + shift as f64 * shift_ms
                    + pages as f64 * fees.action
                    + if sel > 0 { fees.action } else { 0.0 };
                let aux = d.route_aux[ri];
                if motor < best_motor
                    || (motor == best_motor
                        && (code < &best_code || (code == &best_code && aux < best_aux)))
                {
                    best_motor = motor;
                    best_code = code.clone();
                    best_aux = aux;
                    best_rank = rank;
                    best_fixed = false;
                }
            }
            if !best_motor.is_finite() {
                return Err(format!("missing target {ti}"));
            }
            let cognitive = fees.surcharge(best_aux as usize, best_rank);
            let length = d.task_lengths[ti];
            let w = d.weights[ti];
            let t = &mut tracks[length.min(5) - 1];
            t.tasks += 1;
            t.mass += w;
            t.length += w * length as f64;
            t.motor += w * best_motor;
            t.cognitive += w * cognitive;
            t.keys += w * min_keys as f64;
            t.selections += w * min_select as f64;
            t.aux += w * best_aux as f64;
            if best_fixed {
                t.one_mass += w;
            }
        }
        // Include request-local allocations' destruction in reported wall time.
        let profile =
            json!({"menuBaseMs":menus.base_ms,"prefixMs":menus.prefix_ms,"abaMs":menus.aba_ms});
        drop(menus);
        drop(codes);
        drop(ranks);
        drop(cache);
        let score = power_score(&tracks, &options["references"])?;
        Ok(
            json!({"id":request["id"],"scheme":d.id,"taskHash":d.task_hash,"tracks":tracks,"score":score,"buildSeconds":build_seconds,"seconds":start.elapsed().as_secs_f64(),"profile":profile}),
        )
    }
}
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<_> = std::env::args().collect();
    if args.len() != 4 && args.len() != 5 {
        return Err("usage: ckt61-stream template.json motor.json error-profile.json [request-defaults.json]".into());
    }
    let start = Instant::now();
    let data: Data = serde_json::from_slice(&fs::read(&args[1])?)?;
    let snapshot = serde_json::from_slice(&fs::read(&args[2])?)?;
    let profile = serde_json::from_slice(&fs::read(&args[3])?)?;
    let worker = Worker::new(data, Motor::new(&snapshot, &profile));
    let defaults: Value = if args.len() == 5 {
        serde_json::from_slice(&fs::read(&args[4])?)?
    } else {
        Value::Null
    };
    drop(snapshot);
    drop(profile);
    println!(
        "{}",
        json!({"ready":true,"scheme":worker.data.id,"tasks":worker.data.targets.len(),"initializationSeconds":start.elapsed().as_secs_f64()})
    );
    for line in io::stdin().lock().lines() {
        let mut request: Value = serde_json::from_str(&line?)?;
        if let Some(base) = defaults["options"].as_object() {
            let mut opts = base.clone();
            if let Some(overrides) = request["options"].as_object() {
                opts.extend(overrides.clone());
            }
            request["options"] = Value::Object(opts);
        }
        let mut response = worker
            .score(&request)
            .unwrap_or_else(|e| json!({"id":request["id"],"error":e}));
        response["memory"] = memory();
        println!("{response}");
        io::stdout().flush()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn completion_fees_match_52_without_duplicate_action_fee() {
        let fees = CompletionFees::new(&json!({})).unwrap();
        assert_eq!(fees.action, 0.0);
        assert_eq!(fees.surcharge(2, 8), 600.0 + 600.0 + 7.0 * 50.0 + 300.0);
        let changed=CompletionFees::new(&json!({"firstAuxMs":100.0,"secondAuxMs":200.0,"thirdAuxMs":400.0,"selectionDecisionMs":800.0,"candidateScanMs":20.0,"pageActionMs":500.0})).unwrap();
        assert_eq!(
            changed.surcharge(4, 8),
            100.0 + 200.0 + 800.0 + 800.0 + 140.0 + 500.0
        );
        assert!(CompletionFees::new(&json!({"pageActionMs":-1.0})).is_err());
    }
    #[test]
    fn power_anchor_preserves_classic_mean() {
        let references = json!({"q":[0.2,0.2,0.2,0.2,0.2],"costs":{"classic-shape":[80,90,100,110,120],"classic-tone":[120,110,100,90,80]}});
        let make = |name: &str| -> [Track; 5] {
            std::array::from_fn(|i| Track {
                mass: 1.0,
                motor: references["costs"][name][i].as_f64().unwrap(),
                ..Track::default()
            })
        };
        let a = power_score(&make("classic-shape"), &references)
            .unwrap()
            .unwrap();
        let b = power_score(&make("classic-tone"), &references)
            .unwrap()
            .unwrap();
        assert!(((a + b) / 2.0 - 10.0).abs() < 1e-12);
        assert!(power_score(&make("classic-shape"), &json!({"q":[1],"costs":{}})).is_err());
    }
    #[test]
    fn postponed_candidates_remain_competitors() {
        let known = HashMap::from([(0, 2), (1, 3)]);
        assert_eq!(postpone(vec![0, 1, 2, 3], &known, None), vec![2, 1, 0, 3]);
        assert_eq!(
            postpone(vec![0, 1, 2, 3], &known, Some(0)),
            vec![0, 2, 1, 3]
        );
    }
}
