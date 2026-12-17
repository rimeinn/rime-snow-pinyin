/** Common-data experiment, not a replacement scoring contract. */
const { abaCode, protectAba } = require("../research/ckt61-aba.js");
const { balanceIds } = require("../research/ckt61-balance.js");
const ABC = "abcdefghijklmnopqrstuvwxyz";
export function selectableAba(d: any) {
	const key = (s: number, n?: number) =>
		[
			...d.tokens.slice(
				d.signatureOffsets[s],
				n ? d.signatureOffsets[s] + n : d.signatureOffsets[s + 1],
			),
		].join(",");
	const prefix = new Map(
		(d.abaPrefixIds || []).map((s: number) => [key(s), s]),
	);
	const lookup = ABC.repeat(3) + ABC.toUpperCase().repeat(3),
		routes: number[] = [],
		aux: number[] = [],
		offsets = [0];
	for (let ti = 0; ti < d.targets.length; ti++) {
		const extra = new Set<number>();
		for (let ri = d.taskOffsets[ti]; ri < d.taskOffsets[ti + 1]; ri++) {
			const s = d.routeIds[ri];
			routes.push(s);
			aux.push(d.routeAux[ri]);
			if (
				d.taskLengths[ti] !== 2 ||
				d.routeAux[ri] !== 0 ||
				d.signatureOffsets[s + 1] - d.signatureOffsets[s] !== 4
			)
				continue;
			const p = prefix.get(key(s, 3)) as number | undefined;
			if (
				p !== undefined &&
				abaCode(
					[...d.tokens.slice(d.signatureOffsets[p], d.signatureOffsets[p + 1])]
						.map((t) => lookup[t])
						.join(""),
				)
			)
				extra.add(p);
		}
		for (const p of extra) {
			routes.push(p);
			aux.push(0);
		}
		offsets.push(routes.length);
	}
	d.routeIds = Uint32Array.from(routes);
	d.routeAux = Uint8Array.from(aux);
	d.taskOffsets = Uint32Array.from(offsets);
	return d;
}
const shifts = (code: string) => (code.match(/[A-Z]+/g) || []).length;
export function outcome(
	code: string,
	rank: number,
	aux: number,
	motor: (s: string) => number,
	fixed = false,
) {
	const selection = Number(rank > 1),
		pages = Math.floor((rank - 1) / 6),
		shift = shifts(code);
	return [
		code,
		rank,
		aux,
		code.length + shift + pages + 1,
		(code.length < 2 ? 0 : motor(code.toUpperCase())) +
			120 +
			pages * 150 +
			selection * 150,
		aux * 300 + selection * (600 + (rank - 1) * 50 + pages * 300),
		Number(fixed),
	];
}
// Original 5.2 stopping rule, with current motor/fees held constant: first
// first-choice stage, else terminal stage; minimum rank, then motor and code.
export function stageChoice(paths: any[], motor: (s: string) => number) {
	let best: any = null;
	for (const p of paths) {
		const value = outcome(p.code, p.rank, p.aux, motor, p.fixed);
		if (
			!best ||
			value[1] < best[1] ||
			(value[1] === best[1] &&
				(value[4] < best[4] ||
					(value[4] === best[4] &&
						(value[0] < best[0] ||
							(value[0] === best[0] && value[2] < best[2])))))
		)
			best = value;
	}
	return best;
}
export function progressive(
	d: any,
	motor: (s: string) => number,
	frozenRanks?: Uint32Array,
	options: any = {},
) {
	const lookup = ABC.repeat(3) + ABC.toUpperCase().repeat(3);
	const codes = Array.from({ length: d.signatureOffsets.length - 1 }, (_, s) =>
		[...d.tokens.slice(d.signatureOffsets[s], d.signatureOffsets[s + 1])]
			.map((t) => lookup[t])
			.join(""),
	);
	const abaIds = new Set(d.abaPrefixIds || []),
		owners = new Map(
			(d.abaOwners || []).map(([id, t]: any[]) => [
				id,
				t === null ? null : t.map((v: number) => lookup[v]).join(""),
			]),
		),
		selected = new Map(
			[...owners].filter(([, c]) => c !== null).map(([id, c]) => [c, id]),
		);
	const buckets = new Map<string, number[]>(),
		shadow = new Map<number, number[]>();
	const remaining = new Uint32Array(d.order.length);
	for (const id of d.targets) remaining[id]++;
	if (!frozenRanks)
		for (let s = 0; s < codes.length; s++) {
			const code = codes[s];
			if (abaIds.has(s) && !abaCode(code)) continue;
			const prior = buckets.get(code);
			if (prior) prior.push(s);
			else buckets.set(code, [s]);
			for (
				let j = d.competitorOffsets[s];
				j < d.competitorOffsets[s + 1];
				j++
			) {
				const id = d.competitorIds[j];
				if (remaining[id]) continue;
				if (d.lengths[id] >= 5 && code.length !== d.lengths[id]) continue;
				const list = shadow.get(id);
				if (list) list.push(s);
				else shadow.set(id, [s]);
			}
		}
	const rows: any[] = Array.from({ length: d.targets.length }, (_, ti) => ({
		target: d.targets[ti],
		ti,
		next: 0,
		stages: [],
	}));
	for (const [target, sigs] of shadow) {
		remaining[target] = 1;
		rows.push({
			target,
			ti: -1,
			next: 0,
			stages: [],
			sigs: [...new Set(sigs)],
		});
	}
	const fixedById = new Map(
		(d.fixed || []).map(([code, id]: any[]) => [id, code]),
	);
	for (const row of rows) {
		const stages = new Map<number, any[]>();
		const add = (p: any) => {
			const n = p.code.length;
			const list = stages.get(n);
			if (list) list.push(p);
			else stages.set(n, [p]);
		};
		if (row.ti >= 0) {
			for (
				let ri = d.taskOffsets[row.ti];
				ri < d.taskOffsets[row.ti + 1];
				ri++
			) {
				const s = d.routeIds[ri];
				if (abaIds.has(s) && !abaCode(codes[s])) continue;
				add({ code: codes[s], aux: d.routeAux[ri], ri });
			}
			if (d.taskFixed[row.ti])
				add({
					code: String.fromCharCode(d.taskFixed[row.ti]),
					aux: 0,
					rank: 1,
					fixed: true,
				});
		} else {
			for (const s of row.sigs) add({ code: codes[s], aux: 0 });
			if (fixedById.has(row.target))
				add({ code: fixedById.get(row.target), aux: 0, rank: 1, fixed: true });
			delete row.sigs;
		}
		row.stages = [...stages].sort((a, b) => a[0] - b[0]);
	}
	const result: any[] = new Array(d.targets.length);
	let active = rows;
	const orders = [
		...new Set(rows.flatMap((r) => r.stages.map((s: any) => s[0]))),
	].sort((a: any, b: any) => a - b);
	const fixed = new Map(d.fixed),
		cacheMotor = new Map<string, number>();
	if (options.standardFixed)
		for (const [tokens, id] of d.standardFixed || [])
			fixed.set(tokens.map((t: number) => lookup[t]).join(""), id);
	const interval = (code: string) => {
		let v = cacheMotor.get(code);
		if (v === undefined) {
			v = motor(code);
			cacheMotor.set(code, v);
		}
		return v;
	};
	for (const n of orders) {
		const ranked = new Map<string, Map<number, number>>();
		const next: any[] = [],
			finished: number[] = [];
		const rank = (code: string, target: number) => {
			let map = ranked.get(code);
			if (!map) {
				const all: number[] = [];
				for (const s of buckets.get(code) || [])
					for (
						let j = d.competitorOffsets[s];
						j < d.competitorOffsets[s + 1];
						j++
					) {
						const id = d.competitorIds[j];
						if (remaining[id]) all.push(id);
					}
				let ids = [...new Set(all)].sort((a, b) => d.order[a] - d.order[b]);
				if (
					options.lengthBalance !== false &&
					d.capacity === "21x26" &&
					code.length >= 4 &&
					/^[a-z]+$/.test(code)
				)
					ids = balanceIds(ids, d.lengths);
				if (abaCode(code) && d.capacity === "21x26")
					ids = protectAba(ids, code, owners, selected);
				const owner = fixed.get(code);
				if (owner !== undefined && remaining[owner])
					ids = [owner, ...ids.filter((id) => id !== owner)];
				map = new Map(ids.map((id, i) => [id, i + 1]));
				ranked.set(code, map);
			}
			return map.get(target) || 0;
		};
		for (const row of active) {
			const stage = row.stages[row.next];
			if (!stage || stage[0] !== n) {
				next.push(row);
				continue;
			}
			const paths = stage[1]
				.map((p: any) => ({
					...p,
					rank: p.fixed
						? 1
						: frozenRanks
							? frozenRanks[p.ri]
							: rank(p.code, row.target),
				}))
				.filter((p: any) => p.rank > 0);
			if (!paths.length) throw Error(`missing stage ${row.ti}/${n}`);
			const terminal = row.next === row.stages.length - 1;
			if (terminal || paths.some((p: any) => p.rank === 1)) {
				if (row.ti >= 0) result[row.ti] = stageChoice(paths, interval);
				finished.push(row.target);
			} else {
				row.next++;
				next.push(row);
			}
		}
		// A text with multiple reading tasks remains a competitor until all groups
		// finish; its ID is still deduplicated in every menu. Do not silently drop
		// unresolved readings when a different reading has found a first choice.
		for (const id of finished) remaining[id]--;
		active = next;
	}
	if (active.length || result.some((r) => !r))
		throw Error("unresolved common tasks");
	return result;
}
