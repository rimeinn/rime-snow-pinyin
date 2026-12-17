"use strict";
const { ENGINEERING_SCENARIOS } = require("./ckt_v6_production.js");
const { sensitivityScenarios } = require("./ckt_v6_motor_adapter.js");
function scenarios() {
	const cognitive = { aux: 300, decision: 600, scan: 50, page: 300, recall: 0 };
	const result = Object.fromEntries(
		Object.entries(sensitivityScenarios()).map(([k, motor]) => [
			k,
			{ motor, cognitive },
		]),
	);
	for (const field of ["aux", "decision", "scan", "page"])
		for (const factor of [0, 2])
			result[`${field}-${factor}x`] = {
				motor: ENGINEERING_SCENARIOS.central,
				cognitive: { ...cognitive, [field]: cognitive[field] * factor },
			};
	result["recall-150"] = {
		motor: ENGINEERING_SCENARIOS.central,
		cognitive: { ...cognitive, recall: 150 },
	};
	return result;
}
function pathCost(p, parameters) {
	const pages = Math.floor((p.rank - 1) / 6),
		selected = Number(p.rank > 1);
	const shift = (
		p.code.match(
			parameters.motor.shiftRunMs === undefined ? /[A-Z]/g : /[A-Z]+/g,
		) || []
	).length;
	// Standalone conventional-code model: one final confirmation/selection action.
	const keys = p.code.length + shift + pages + 1;
	const m = parameters.motor;
	const motor =
		p.intervals +
		m.firstKeyMs +
		shift * (m.shiftRunMs ?? m.shiftMs) +
		pages * m.selectionKeyMs +
		(selected ? m.selectionKeyMs : m.spaceMs);
	const c = parameters.cognitive;
	const cognitive =
		p.aux * c.aux +
		selected * (c.decision + (p.rank - 1) * c.scan + pages * c.page) +
		(p.fixed ? c.recall : 0);
	return { ...p, keys, selections: selected, pages, shift, motor, cognitive };
}
function choose(paths, parameters) {
	if (!paths.length) throw Error("missing target paths");
	return paths
		.map((p) => pathCost(p, parameters))
		.sort(
			(a, b) =>
				a.selections - b.selections ||
				a.keys - b.keys ||
				a.motor - b.motor ||
				(a.code < b.code ? -1 : a.code > b.code ? 1 : 0) ||
				a.aux - b.aux,
		)[0];
}
function summarize(tracks, q) {
	if (tracks.some((t) => !t.mass)) return null;
	const length = tracks.reduce((s, t, i) => s + (q[i] * t.length) / t.mass, 0);
	return Object.fromEntries(
		["motor", "cognitive", "keys", "selections", "aux"].map((k) => [
			k,
			tracks.reduce((s, t, i) => s + (q[i] * t[k]) / t.mass, 0) / length,
		]),
	);
}
function postponed(raw, known, fixed) {
	const head = raw.slice(0, 10),
		tail = raw.slice(10);
	const pinned = head.filter((x) => x === fixed),
		other = head.filter((x) => x !== fixed);
	const regular = other.filter((x) => !known.has(x));
	const prior = other
		.filter((x) => known.has(x))
		.sort((a, b) => known.get(b) - known.get(a));
	const reordered = [
		...pinned,
		...regular.slice(0, 1),
		...prior,
		...regular.slice(1),
		...tail,
	];
	return reordered;
}
function searchParameters(shiftRunMs = 0) {
	if (!Number.isFinite(shiftRunMs) || shiftRunMs < 0)
		throw Error("shiftRunMs must be a nonnegative finite cost");
	return {
		motor: { firstKeyMs: 120, spaceMs: 0, shiftRunMs, selectionKeyMs: 150 },
		cognitive: { aux: 300, decision: 600, scan: 50, page: 300, recall: 0 },
	};
}
module.exports = {
	scenarios,
	pathCost,
	choose,
	summarize,
	postponed,
	searchParameters,
};
