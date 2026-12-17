/** Apply 5.2 single-character main-reading, 2/3/4-code completion contract. */
import { createHash } from "node:crypto";
import {
	ckt61StandardCodes,
	type BenchmarkSchemeId,
} from "../lib/benchmark-schemes";
const lookup =
	"abcdefghijklmnopqrstuvwxyz".repeat(3) +
	"ABCDEFGHIJKLMNOPQRSTUVWXYZ".repeat(3);
export function applySingleMain(
	d: any,
	names: string[],
	policy: {
		version: string;
		readings: Record<string, string>;
		competitionWeights?: Record<string, number>;
		excludedNonSyllabic: string[];
	},
) {
	const allowed = new Map<number, Set<string>>();
	// Ranking frequency and scoring mass are distinct: a text's total frequency
	// must not inflate an individual dictionary candidate's priority. Reassign
	// only the existing single-character priority slots; words remain unchanged.
	if (policy.competitionWeights) {
		const singles = names
			.map((_, id) => id)
			.filter((id) => d.lengths[id] === 1);
		const slots = singles.map((id) => d.order[id]).sort((a, b) => a - b);
		singles.sort(
			(a, b) =>
				(policy.competitionWeights![names[b]] || 0) -
					(policy.competitionWeights![names[a]] || 0) ||
				d.order[a] - d.order[b],
		);
		for (let i = 0; i < singles.length; i++) d.order[singles[i]] = slots[i];
	}
	const missing: string[] = [];
	for (let id = 0; id < names.length; id++) {
		if (d.lengths[id] !== 1) continue;
		const reading = policy.readings[names[id]];
		const codes = reading
			? ckt61StandardCodes(d.id as BenchmarkSchemeId, names[id], [
					reading,
				]).filter((r) => r.code.length <= 4)
			: [];
		allowed.set(
			id,
			new Set(codes.map((r) => `${r.code}:${r.auxiliaryLength}`)),
		);
	}
	const routes: number[] = [],
		aux: number[] = [],
		offsets = [0];
	const keptTasks: number[] = [];
	let removedRoutes = 0,
		removedEdges = 0,
		removedMass = 0;
	const decode = (s: number) =>
		[...d.tokens.slice(d.signatureOffsets[s], d.signatureOffsets[s + 1])]
			.map((t: number) => lookup[t])
			.join("");
	for (let ti = 0; ti < d.targets.length; ti++) {
		const isSingle = d.taskLengths[ti] === 1;
		if (isSingle && policy.excludedNonSyllabic.includes(names[d.targets[ti]])) {
			removedMass += d.weights[ti];
			continue;
		}
		keptTasks.push(ti);
		for (let ri = d.taskOffsets[ti]; ri < d.taskOffsets[ti + 1]; ri++) {
			const s = d.routeIds[ri];
			if (
				isSingle &&
				!allowed.get(d.targets[ti])?.has(`${decode(s)}:${d.routeAux[ri]}`)
			) {
				removedRoutes++;
				continue;
			}
			routes.push(s);
			aux.push(d.routeAux[ri]);
		}
		if (isSingle && routes.length === offsets.at(-1))
			missing.push(names[d.targets[ti]]);
		offsets.push(routes.length);
	}
	if (missing.length)
		throw Error(
			`Frozen main reading has no existing standard path: ${missing.join("、")}`,
		);
	const ids: number[] = [],
		competitorOffsets = [0];
	for (let s = 0; s < d.signatureOffsets.length - 1; s++) {
		let code: string | undefined;
		for (let j = d.competitorOffsets[s]; j < d.competitorOffsets[s + 1]; j++) {
			const id = d.competitorIds[j];
			if (d.lengths[id] === 1) {
				code ??= decode(s);
				const codes = allowed.get(id)!;
				if (![...codes].some((c) => c.startsWith(code + ":"))) {
					removedEdges++;
					continue;
				}
			}
			ids.push(id);
		}
		competitorOffsets.push(ids.length);
	}
	d.routeIds = routes;
	d.routeAux = aux;
	d.taskOffsets = offsets;
	for (const field of ["targets", "weights", "taskLengths", "taskFixed"])
		d[field] = keptTasks.map((ti) => d[field][ti]);
	d.competitorIds = ids;
	d.competitorOffsets = competitorOffsets;
	d.taskHash = createHash("sha256")
		.update(d.taskHash + "\n" + JSON.stringify(policy))
		.digest("hex");
	d.singleReadingPolicy = {
		version: policy.version,
		maximumCodeLength: 4,
		removedRoutes,
		removedEdges,
		excludedNonSyllabic: policy.excludedNonSyllabic,
		removedMass,
	};
	return d.singleReadingPolicy;
}
