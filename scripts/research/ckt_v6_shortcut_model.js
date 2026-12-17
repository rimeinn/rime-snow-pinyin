"use strict";

// Pure scoring kernel. The caller must generate candidate-layout paths and
// evaluate their motor/cognitive costs; old physical codes are not remapped here.
function finiteNonnegative(value, name) {
	if (!Number.isFinite(value) || value < 0) throw new Error(`invalid ${name}`);
}

function choosePath(paths) {
	if (!paths.length) throw new Error("target has no legal path");
	for (const p of paths) {
		if (p.legal !== true)
			throw new Error("path requires legality/competition check");
		for (const key of ["selections", "keys", "motorMs", "cognitiveMs"])
			finiteNonnegative(p[key], key);
		if (!Number.isInteger(p.keys) || !Number.isInteger(p.selections))
			throw new Error("physical key and selection counts must be integers");
		if (!p.id || !p.origin) throw new Error("missing path identity/origin");
	}
	return [...paths].sort(
		(a, b) =>
			a.selections - b.selections ||
			a.keys - b.keys ||
			a.motorMs - b.motorMs ||
			a.id.localeCompare(b.id),
	)[0];
}

function evaluate(tasks, q, getPaths) {
	if (q.length !== 5 || Math.abs(q.reduce((a, b) => a + b, 0) - 1) > 1e-9)
		throw new Error("five normalized word-count weights required");
	q.forEach((v) => finiteNonnegative(v, "q"));
	const tracks = Array.from({ length: 5 }, () => ({
		mass: 0,
		motor: 0,
		cognitive: 0,
		keys: 0,
		length: 0,
		shortcutMass: 0,
	}));
	const ids = new Set();
	for (const task of tasks) {
		if (ids.has(task.id))
			throw new Error("duplicate target would double-count frequency");
		ids.add(task.id);
		if (
			!task.id ||
			!Number.isInteger(task.length) ||
			task.length < 1 ||
			!(task.weight > 0) ||
			!Number.isFinite(task.weight)
		)
			throw new Error("invalid frozen target");
		const p = choosePath(getPaths(task));
		const t = tracks[Math.min(task.length, 5) - 1];
		t.mass += task.weight;
		t.motor += task.weight * p.motorMs;
		t.cognitive += task.weight * p.cognitiveMs;
		t.keys += task.weight * p.keys;
		t.length += task.weight * task.length;
		if (p.origin !== "standard") t.shortcutMass += task.weight;
	}
	let motor = 0,
		cognitive = 0,
		keys = 0,
		length = 0;
	tracks.forEach((t, i) => {
		if (!t.mass && q[i] > 0) throw new Error(`missing task class ${i + 1}`);
		if (!t.mass) return;
		motor += (q[i] * t.motor) / t.mass;
		cognitive += (q[i] * t.cognitive) / t.mass;
		keys += (q[i] * t.keys) / t.mass;
		length += (q[i] * t.length) / t.mass;
	});
	return {
		motorMsPerHan: motor / length,
		cognitiveMsPerHan: cognitive / length,
		effectiveMsPerHan: (motor + cognitive) / length,
		keysPerHan: keys / length,
		tracks,
	};
}

function normalize(costs, references = ["snow_jiandao", "snow_sanpin"]) {
	if (references.length !== 2)
		throw new Error("two production references required");
	const values = references.map((id) => costs[id]);
	if (values.some((v) => !Number.isFinite(v) || v <= 0))
		throw new Error("missing reference cost");
	const baseline = (values[0] + values[1]) / 2;
	for (const value of Object.values(costs)) finiteNonnegative(value, "cost");
	return {
		baseline,
		scores: Object.fromEntries(
			Object.entries(costs).map(([id, cost]) => [id, (10 * cost) / baseline]),
		),
	};
}

module.exports = { choosePath, evaluate, normalize };
