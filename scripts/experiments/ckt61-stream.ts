/** Resident, exact-to-static-model scoring of frozen sound-group layouts. */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { deserialize } from "bun:jsc";
import { createInterface } from "node:readline";
const { validateLayout, ALPHABET } = require("../research/ckt61-template.js");
const { loadMotor } = require("../research/ckt_v6_motor_adapter.js");
const {
	choose,
	postponed,
	searchParameters,
	scenarios,
} = require("../research/ckt61-core.js");
const { balanceIds } = require("../research/ckt61-balance.js");
const { abaCode, protectAba } = require("../research/ckt61-aba.js");
const { powerScores } = require("../research/ckt61-power.js");

export function prepare(file: string, benchmark: string) {
	const data = deserialize(readFileSync(file));
	if (data.version !== 2)
		throw Error("compact version 2 required; run pack-ckt61.ts");
	const calibration = JSON.parse(
		readFileSync(join(dirname(file), "motor-calibration.json"), "utf8"),
	);
	const model = loadMotor(benchmark, { blockError: true, calibration });
	for (const [file, hash] of Object.entries(data.motorHashes))
		if (model.hashes[file] !== hash) throw Error(`changed motor input ${file}`);
	const old = require(join(benchmark, "tools/ckt_v4_model.js"));
	const order = data.order;
	const lengthText = Array.from({ length: 256 }, (_, i) => "字".repeat(i));
	const fixed = new Map<string, number>(data.fixed);
	const longTemplate = new Uint8Array(data.signatureOffsets.length - 1);
	for (let i = 0; i < longTemplate.length; i++) {
		const begin = data.signatureOffsets[i],
			end = data.signatureOffsets[i + 1];
		if (end - begin < 5 || data.tokens[begin + 4] < 78) continue;
		let eligible = true;
		for (let j = begin; j < end; j++)
			if (data.tokens[j] % 78 >= 26) {
				eligible = false;
				break;
			}
		if (eligible) longTemplate[i] = 1;
	}
	const longRank = new Uint32Array(data.routeIds.length);
	for (let ti = 0; ti < data.targets.length; ti++)
		for (let ri = data.taskOffsets[ti]; ri < data.taskOffsets[ti + 1]; ri++) {
			const signature = data.routeIds[ri];
			if (!longTemplate[signature]) continue;
			let rank = 1,
				found = false;
			for (
				let j = data.competitorOffsets[signature];
				j < data.competitorOffsets[signature + 1];
				j++
			) {
				const id = data.competitorIds[j];
				if (id === data.targets[ti]) found = true;
				if (order[id] < order[data.targets[ti]]) rank++;
			}
			if (found) longRank[ri] = rank;
		}
	return {
		data,
		// Diagnostic consumers reuse the exact same frozen scalar motor.
		intervalCost: model.scalarNative,
		score(layout: any, options: any = {}) {
			validateLayout(layout);
			const start = performance.now();
			const profiling = Boolean(options.profile);
			const audit: any[] = [];
			const allOutcomes: any[] = options.allOutcomes
				? new Array(data.targets.length)
				: [];
			const menuAudit: any[] = [];
			let activeTrack = 0,
				menuDepth = 0;
			const detail = Array.from({ length: 5 }, () => ({
				totalMs: 0,
				menuMs: 0,
				balanceMs: 0,
				motorMs: 0,
				motorMisses: 0,
				routeVisits: 0,
				menuCalls: 0,
				prefixMs: 0,
				abaMs: 0,
			}));
			const motorCache = new Map<string, number>();
			const intervalCost = (code: string) => {
				if (code.length < 2) return 0;
				const physical = code.toUpperCase();
				let cost = motorCache.get(physical);
				if (cost === undefined) {
					const began = profiling ? performance.now() : 0;
					cost = model.scalarNative(physical);
					if (profiling) {
						detail[activeTrack].motorMs += performance.now() - began;
						detail[activeTrack].motorMisses++;
					}
					if (!Number.isFinite(cost)) throw Error(`unsupported motor ${code}`);
					motorCache.set(physical, cost!);
				}
				return cost;
			};
			const letters = layout.initial + layout.final + ALPHABET;
			const lookup = letters + letters.toUpperCase();
			const abaIds = new Set<number>(data.abaPrefixIds || []);
			const abaOwners = new Map<number, string | null>(
				(data.abaOwners || []).map(([id, tokens]: any[]) => [
					id,
					tokens === null
						? null
						: tokens.map((t: number) => lookup[t]).join(""),
				]),
			);
			const abaSelected = new Map<string, number>();
			for (const [id, code] of abaOwners)
				if (code !== null) abaSelected.set(code, id);
			const abaCodes = new Set<string>();
			const reuseLong =
				new Set(layout.initial).size === 26 && !options.forceRebuildLong;
			const decodeAt = (i: number) => {
				let code = "";
				for (
					let j = data.signatureOffsets[i];
					j < data.signatureOffsets[i + 1];
					j++
				)
					code += lookup[data.tokens[j]];
				return code;
			};
			const codes: string[] = new Array(data.signatureOffsets.length - 1);
			for (let i = 0; i < codes.length; i++) {
				if (!(reuseLong && longTemplate[i])) codes[i] = decodeAt(i);
			}
			const buckets = new Map<string, number | number[]>();
			for (let i = 0; i < codes.length; i++) {
				if (codes[i] === undefined) continue;
				if (abaIds.has(i)) {
					if (options.disableAba || !abaCode(codes[i])) continue;
					abaCodes.add(codes[i]);
				}
				const code = codes[i],
					prior = buckets.get(code);
				if (prior === undefined) buckets.set(code, i);
				else if (typeof prior === "number") buckets.set(code, [prior, i]);
				else prior.push(i);
			}
			const menus = new Map<string, number[]>();
			function menu(code: string): number[] {
				if (!profiling) return buildMenu(code);
				const abaStart = abaCodes.has(code) ? performance.now() : null;
				const outer = menuDepth++ === 0,
					began = outer ? performance.now() : 0;
				try {
					return buildMenu(code);
				} finally {
					if (abaStart !== null)
						detail[activeTrack].abaMs += performance.now() - abaStart;
					menuDepth--;
					if (outer) {
						detail[activeTrack].menuMs += performance.now() - began;
						detail[activeTrack].menuCalls++;
					}
				}
			}
			function buildMenu(code: string): number[] {
				const cached = menus.get(code);
				if (cached) return cached;
				const entry = buckets.get(code),
					raw: number[] = [];
				if (entry !== undefined)
					for (const template of typeof entry === "number" ? [entry] : entry)
						for (
							let j = data.competitorOffsets[template];
							j < data.competitorOffsets[template + 1];
							j++
						)
							raw.push(data.competitorIds[j]);
				if (raw.length <= 1 && !fixed.has(code)) return raw;
				let values = [...new Set(raw)].sort((a, b) => order[a] - order[b]);
				const isAba = abaCodes.has(code);
				if (isAba) values = protectAba(values, code, abaOwners, abaSelected);
				if (
					data.capacity === "21x26" &&
					code.length >= 4 &&
					/^[a-z]+$/.test(code)
				) {
					const began = profiling ? performance.now() : 0;
					values = balanceIds(values, data.lengths);
					if (profiling)
						detail[activeTrack].balanceMs += performance.now() - began;
				}
				const owner = fixed.get(code);
				if (owner !== undefined)
					values = [owner, ...values.filter((id) => id !== owner)];
				const known = new Map<number, number>();
				const prefixStart = profiling ? performance.now() : 0;
				let nestedPrefixMs = 0;
				if (!(/[A-Z]/.test(code) && code.length >= 5))
					for (let n = 1; n < code.length; n++) {
						const prefix = code.slice(0, n);
						if (!buckets.has(prefix)) continue;
						const before = profiling ? performance.now() : 0;
						const first = menu(prefix)[0];
						if (profiling) nestedPrefixMs += performance.now() - before;
						if (first !== undefined) known.set(first, n);
					}
				let result = postponed(values, known, owner);
				if (profiling)
					detail[activeTrack].prefixMs +=
						performance.now() - prefixStart - nestedPrefixMs;
				if (isAba) result = protectAba(result, code, abaOwners, abaSelected);
				if (
					options.audit &&
					menuAudit.length < 20 &&
					known.size &&
					result.length > 2 &&
					result[0] !== values[0]
				)
					menuAudit.push({
						code,
						before: values.slice(0, 10),
						after: result.slice(0, 10),
						known: [...known],
					});
				menus.set(code, result);
				return result;
			}
			const built = performance.now();
			const maxRssMiB = Number(process.env.CKT61_MAX_RSS_MIB || 4096);
			let lastGcRss = 0;
			const checkMemory = () => {
				if (
					process.memoryUsage().rss / 1048576 >
					Math.min(Math.max(2048, lastGcRss + 256), maxRssMiB * 0.9)
				) {
					Bun.gc(true);
					lastGcRss = process.memoryUsage().rss / 1048576;
				}
				if (process.memoryUsage().rss / 1048576 > maxRssMiB)
					throw Error(
						`resident scoring exceeded ${maxRssMiB} MiB memory guard`,
					);
			};
			checkMemory();
			const parameters = options.legacyEngineering
				? scenarios().central
				: searchParameters(options.shiftRunMs ?? 0);
			const tracks = Array.from({ length: 5 }, () => ({
				mass: 0,
				tasks: 0,
				motor: 0,
				cognitive: 0,
				keys: 0,
				selections: 0,
				aux: 0,
				length: 0,
				oneMass: 0,
			}));
			let missing = 0;
			const ranks = new Uint32Array(data.routeIds.length);
			const shifts = new Uint8Array(codes.length);
			const shiftCount = (code: string) => {
				let count = 0,
					prior = false;
				for (let i = 0; i < code.length; i++) {
					const upper = code.charCodeAt(i) < 97;
					if (upper && (!prior || parameters.motor.shiftRunMs === undefined))
						count++;
					prior = upper;
				}
				return count;
			};
			for (let i = 0; i < codes.length; i++)
				if (codes[i]) shifts[i] = shiftCount(codes[i]);
			const m = parameters.motor,
				c = parameters.cognitive;
			let trackBegan = performance.now();
			const preparedMs = trackBegan - built;
			for (let ti = 0; ti < data.targets.length; ti++) {
				const category = Math.min(data.taskLengths[ti], 5) - 1;
				if (category !== activeTrack) {
					const now = performance.now();
					detail[activeTrack].totalMs += now - trackBegan;
					trackBegan = now;
					activeTrack = category;
				}
				if (profiling)
					detail[activeTrack].routeVisits +=
						data.taskOffsets[ti + 1] - data.taskOffsets[ti];
				if (ti % 10000 === 0) checkMemory();
				const target = data.targets[ti],
					weight = data.weights[ti],
					length = data.taskLengths[ti];
				let minSelect = Infinity,
					minKeys = Infinity;
				if (data.taskFixed[ti]) {
					minSelect = 0;
					minKeys = 2;
				}
				for (
					let ri = data.taskOffsets[ti];
					ri < data.taskOffsets[ti + 1];
					ri++
				) {
					const signature = data.routeIds[ri];
					if (codes[signature] === undefined) {
						codes[signature] = decodeAt(signature);
						shifts[signature] = shiftCount(codes[signature]);
					}
					const code = codes[signature],
						rank =
							reuseLong && longTemplate[signature]
								? longRank[ri]
								: menu(code).indexOf(target) + 1;
					ranks[ri] = rank;
					if (!rank) continue;
					const selection = Number(rank > 1),
						keys =
							code.length + shifts[signature] + Math.floor((rank - 1) / 6) + 1;
					if (
						selection < minSelect ||
						(selection === minSelect && keys < minKeys)
					) {
						minSelect = selection;
						minKeys = keys;
					}
				}
				let bestMotor = Infinity,
					bestCode = "",
					bestAux = 0,
					bestRank = 1,
					bestFixed = false;
				if (data.taskFixed[ti] && minSelect === 0 && minKeys === 2) {
					bestMotor = m.firstKeyMs + m.spaceMs;
					bestCode = String.fromCharCode(data.taskFixed[ti]);
					bestFixed = true;
				}
				for (
					let ri = data.taskOffsets[ti];
					ri < data.taskOffsets[ti + 1];
					ri++
				) {
					const rank = ranks[ri];
					if (!rank) continue;
					const signature = data.routeIds[ri],
						code = codes[signature],
						selection = Number(rank > 1),
						pages = Math.floor((rank - 1) / 6),
						shift = shifts[signature];
					if (
						selection !== minSelect ||
						code.length + shift + pages + 1 !== minKeys
					)
						continue;
					const motor =
							intervalCost(code) +
							m.firstKeyMs +
							shift * (m.shiftRunMs ?? m.shiftMs) +
							pages * m.selectionKeyMs +
							(selection ? m.selectionKeyMs : m.spaceMs),
						aux = data.routeAux[ri];
					if (
						motor < bestMotor ||
						(motor === bestMotor &&
							(code < bestCode || (code === bestCode && aux < bestAux)))
					) {
						bestMotor = motor;
						bestCode = code;
						bestAux = aux;
						bestRank = rank;
						bestFixed = false;
					}
				}
				if (!Number.isFinite(bestMotor)) {
					missing++;
					continue;
				}
				const cognitive =
					bestAux * c.aux +
					minSelect *
						(c.decision +
							(bestRank - 1) * c.scan +
							Math.floor((bestRank - 1) / 6) * c.page) +
					(bestFixed ? c.recall : 0);
				if (
					options.audit &&
					(options.auditTargets?.includes(target) ||
						(audit.length < 100 && bestRank > 1)) &&
					data.taskOffsets[ti + 1] - data.taskOffsets[ti] > 1
				)
					audit.push({
						target,
						bestCode,
						bestRank,
						bestAux,
						length,
						routes: Array.from(
							{ length: data.taskOffsets[ti + 1] - data.taskOffsets[ti] },
							(_, i) => {
								const ri = data.taskOffsets[ti] + i;
								return {
									code: codes[data.routeIds[ri]],
									rank: ranks[ri],
									aux: data.routeAux[ri],
								};
							},
						),
					});
				const track = tracks[Math.min(length, 5) - 1];
				if (options.allOutcomes)
					allOutcomes[ti] = [
						bestCode,
						bestRank,
						bestAux,
						minKeys,
						bestMotor,
						cognitive,
						Number(bestFixed),
					];
				track.tasks++;
				track.mass += weight;
				track.length += weight * length;
				track.motor += weight * bestMotor;
				track.cognitive += weight * cognitive;
				track.keys += weight * minKeys;
				track.selections += weight * minSelect;
				track.aux += weight * bestAux;
				if (bestFixed) track.oneMass += weight;
			}
			detail[activeTrack].totalMs += performance.now() - trackBegan;
			if (missing) throw Error(`missing ${missing} targets`);
			const scores = options.references
				? powerScores(
						{
							...options.references.costs,
							candidate: tracks.map((t) => (t.motor + t.cognitive) / t.mass),
						},
						options.references.q,
					).scores
				: undefined;
			return {
				allOutcomes: options.allOutcomes ? allOutcomes : undefined,
				routeRanks: options.allOutcomes ? ranks : undefined,
				audit: options.audit ? { targets: audit, menus: menuAudit } : undefined,
				profile: profiling
					? {
							buildMs: built - start,
							preparedMs,
							tracks: detail,
							note: "track elapsed includes lazy shared menus attributed to first requester; balance is a subset of menu; profiling adds timer overhead",
						}
					: undefined,
				score: scores?.candidate,
				scheme: data.id,
				tracks,
				taskHash: data.taskHash,
				seconds: (performance.now() - start) / 1000,
				buildSeconds: (built - start) / 1000,
			};
		},
	};
}
if (import.meta.main) {
	const [
		file,
		benchmark = "D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark",
	] = process.argv.slice(2);
	const start = performance.now(),
		worker = prepare(file, benchmark);
	Bun.gc(true);
	console.log(
		JSON.stringify({
			ready: true,
			retainedMiB: process.memoryUsage().rss / 1048576,
			scheme: worker.data.id,
			tasks: worker.data.targets.length,
			initializationSeconds: (performance.now() - start) / 1000,
			identity: { initial: ALPHABET, final: ALPHABET },
		}),
	);
	for await (const line of createInterface({
		input: process.stdin,
		crlfDelay: Infinity,
	})) {
		const request = JSON.parse(line);
		try {
			const begin = performance.now();
			const response = worker.score(request.layout, request.options);
			const beforeGcMiB = process.memoryUsage().rss / 1048576;
			Bun.gc(true);
			console.log(
				JSON.stringify({
					id: request.id,
					...response,
					computeSeconds: response.seconds,
					seconds: (performance.now() - begin) / 1000,
					beforeGcMiB,
					retainedMiB: process.memoryUsage().rss / 1048576,
					peakMiB: process.resourceUsage().maxRSS / 1024,
				}),
			);
		} catch (error) {
			console.log(JSON.stringify({ id: request.id, error: String(error) }));
		}
	}
}
