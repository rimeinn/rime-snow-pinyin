import { readFileSync, writeFileSync } from "node:fs";
import { serialize, deserialize } from "bun:jsc";
export function pack(data: any) {
	if (data.version === 2) return data;
	const offsets = (arrays: any[]) => {
		const result = new Uint32Array(arrays.length + 1);
		arrays.forEach((v, i) => {
			result[i + 1] = result[i] + v.length;
		});
		return result;
	};
	const signatureOffsets = offsets(data.signatures),
		tokens = new Uint8Array(signatureOffsets.at(-1)!);
	data.signatures.forEach((s: string, i: number) => {
		for (let j = 0; j < s.length; j++)
			tokens[signatureOffsets[i] + j] = s.charCodeAt(j) - 256;
	});
	const competitorOffsets = offsets(data.competitors),
		competitorIds = new Uint32Array(competitorOffsets.at(-1)!);
	data.competitors.forEach((v: Uint32Array, i: number) =>
		competitorIds.set(v, competitorOffsets[i]),
	);
	const order = new Uint32Array(data.names.length);
	Array.from({ length: order.length }, (_, i) => i)
		.sort(
			(a, b) =>
				data.weights[b] - data.weights[a] ||
				(data.names[a] < data.names[b] ? -1 : 1),
		)
		.forEach((id, i) => {
			order[id] = i;
		});
	const lengths = Uint16Array.from(
		data.names.map((n: string) => [...n].length),
	);
	const taskOffsets = offsets(data.tasks.map((t: any) => t.routes));
	const routeIds = new Uint32Array(taskOffsets.at(-1)!),
		routeAux = new Uint8Array(routeIds.length);
	data.tasks.forEach((t: any, i: number) =>
		t.routes.forEach(([id, aux]: number[], j: number) => {
			routeIds[taskOffsets[i] + j] = id;
			routeAux[taskOffsets[i] + j] = aux;
		}),
	);
	return {
		version: 2,
		training: data.training,
		id: data.id,
		capacity: data.capacity,
		signatureOffsets,
		tokens,
		competitorOffsets,
		competitorIds,
		order,
		lengths,
		taskOffsets,
		routeIds,
		routeAux,
		targets: Uint32Array.from(data.tasks.map((t: any) => t.target)),
		weights: Float64Array.from(data.tasks.map((t: any) => t.weight)),
		taskLengths: Uint16Array.from(data.tasks.map((t: any) => t.length)),
		taskFixed: Uint8Array.from(
			data.tasks.map((t: any) => t.fixed?.charCodeAt(0) || 0),
		),
		fixed: data.fixed,
		abaPrefixIds: data.abaPrefixIds || [],
		abaOwners: (data.abaOwners || []).map(([id, signature]: any[]) => [
			id,
			signature === null
				? null
				: [...signature].map((c: any) => c.charCodeAt(0) - 256),
		]),
		prefixContract: data.prefixContract,
		sourceHashes: data.sourceHashes,
		motorHashes: data.motorHashes,
		taskHash: data.taskHash,
	};
}
if (import.meta.main) {
	const [source, target] = process.argv.slice(2);
	writeFileSync(target, serialize(pack(deserialize(readFileSync(source)))));
	console.log(
		JSON.stringify({
			packed: target,
			rssMiB: process.memoryUsage().rss / 1048576,
		}),
	);
}
