import { createHash } from "node:crypto";
/** Remove the same one-key texts from character tasks and buckets everywhere. */
export function excludeOneKeyCharacters(
	data: any,
	names: string[],
	policy: any,
) {
	const excluded = new Set<number>(
		names.flatMap((name, i) =>
			policy.excludedCharacters.includes(name) ? [i] : [],
		),
	);
	const scalarFields = ["targets", "weights", "taskLengths", "taskFixed"];
	const filtered: any = Object.fromEntries(scalarFields.map((k) => [k, []]));
	const offsets = [0],
		routes: number[] = [],
		aux: number[] = [];
	let removedTasks = 0,
		removedMass = 0;
	for (let ti = 0; ti < data.targets.length; ti++) {
		if (data.taskLengths[ti] === 1 && excluded.has(data.targets[ti])) {
			removedTasks++;
			removedMass += data.weights[ti];
			continue;
		}
		for (const k of scalarFields) filtered[k].push(data[k][ti]);
		for (let ri = data.taskOffsets[ti]; ri < data.taskOffsets[ti + 1]; ri++) {
			routes.push(data.routeIds[ri]);
			aux.push(data.routeAux[ri]);
		}
		offsets.push(routes.length);
	}
	for (const k of scalarFields) data[k] = filtered[k];
	data.taskOffsets = offsets;
	data.routeIds = routes;
	data.routeAux = aux;
	const ids: number[] = [],
		competitorOffsets = [0];
	for (let s = 0; s < data.signatureOffsets.length - 1; s++) {
		for (
			let j = data.competitorOffsets[s];
			j < data.competitorOffsets[s + 1];
			j++
		) {
			const id = data.competitorIds[j];
			if (!excluded.has(id)) ids.push(id);
		}
		competitorOffsets.push(ids.length);
	}
	data.competitorIds = ids;
	data.competitorOffsets = competitorOffsets;
	data.fixed = data.fixed.filter(([, id]: any[]) => !excluded.has(id));
	data.standardFixed = data.standardFixed.filter(
		([, id]: any[]) => !excluded.has(id),
	);
	data.taskHash = createHash("sha256")
		.update(data.taskHash + "\n" + JSON.stringify(policy))
		.digest("hex");
	data.singlePolicy = { ...policy, removedTasks, removedMass };
	return data.singlePolicy;
}
