"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const SCHEMES = [
	"oc21-shape",
	"oc21-tone",
	"liandao",
	"classic-shape",
	"classic-tone",
	"rc26-shape",
	"rc26-tone",
	"huandao",
];
const ENGINEERING_SCENARIOS = Object.freeze({
	low: { firstKeyMs: 80, spaceMs: 60, shiftMs: 30, selectionKeyMs: 100 },
	central: { firstKeyMs: 120, spaceMs: 100, shiftMs: 70, selectionKeyMs: 150 },
	high: { firstKeyMs: 180, spaceMs: 160, shiftMs: 120, selectionKeyMs: 220 },
});
function wordTasks(text) {
	const words = new Map();
	for (const line of text.split(/\r?\n/u)) {
		const [word, reading, raw] = line.split("\t");
		const weight = Number(raw);
		if (
			!word ||
			!/^\p{Script=Han}{2,}$/u.test(word) ||
			!reading ||
			reading.startsWith("~") ||
			!(weight > 0) ||
			!Number.isFinite(weight)
		)
			continue;
		if (reading.split(/\s+/u).length !== [...word].length)
			throw Error(`reading length mismatch: ${word}`);
		const t = words.get(word) || {
			id: word,
			text: word,
			length: [...word].length,
			weight: 0,
			readings: [],
		};
		t.weight = Math.max(t.weight, weight);
		if (!t.readings.includes(reading)) t.readings.push(reading);
		words.set(word, t);
	}
	return [...words.values()].sort(
		(a, b) =>
			a.length - b.length ||
			b.weight - a.weight ||
			a.id.localeCompare(b.id, "en"),
	);
}
function physicalSequence(displayCode, instant) {
	const input = displayCode
		.replace(/[⇧?]/gu, "")
		.replaceAll("{PageDown}", "\u0001")
		.replaceAll("[Space]", " ")
		.replace(/\[([0-9])\]/gu, "$1");
	const result = [];
	for (const c of input) {
		if (c === "\u0001") result.push("PageDown");
		else if (/[a-z]/u.test(c)) result.push(c.toUpperCase());
		else if (/[A-Z]/u.test(c)) result.push("Shift", c);
		else if (c === "<" || c === ">")
			result.push("Shift", c === "<" ? "," : ".");
		else if (c === " ") result.push("Space");
		else if (/[0-9;,./\[\]\\']/u.test(c)) result.push(c);
		else throw Error(`unsupported physical input: ${JSON.stringify(c)}`);
	}
	if (!instant) result.push("Space");
	return result;
}
function motorCost(events, projectedMotor, parameters) {
	if (!events.length) throw Error("empty physical sequence");
	for (const [name, value] of Object.entries(parameters))
		if (!Number.isFinite(value) || value < 0) throw Error(`invalid ${name}`);
	let cost = parameters.firstKeyMs;
	let letters = "";
	const flush = () => {
		if (letters.length > 1) {
			const v = projectedMotor(letters);
			if (!v || !Number.isFinite(v.upperMs))
				throw Error(`missing motor sequence ${letters}`);
			cost += v.upperMs;
		}
		letters = "";
	};
	for (const e of events) {
		if (e === "Shift")
			cost += parameters.shiftMs; // surcharge; preserves surrounding letter transition
		else if (e === "Space") {
			flush();
			cost += parameters.spaceMs;
		} else if (e === "PageDown" || /^[0-9]$/u.test(e)) {
			flush();
			cost += parameters.selectionKeyMs;
		} else if (/^[A-Z;,./\[\]\\']$/u.test(e)) letters += e;
		else throw Error(`unsupported motor event ${e}`);
	}
	flush();
	if (!Number.isFinite(cost)) throw Error("incomplete motor parameters");
	return cost;
}
function freeze(root, observations, output) {
	const hashes = {};
	const read = (name) => {
		const raw = fs.readFileSync(path.join(root, name));
		hashes[name] = crypto.createHash("sha256").update(raw).digest("hex");
		return raw.toString("utf8");
	};
	const tasks = wordTasks(read("snow_pinyin.base.dict.yaml"));
	const readings = new Map();
	for (const line of read("snow_pinyin.dict.yaml").split(/\r?\n/u)) {
		const [word, reading] = line.split("\t");
		if (
			!word ||
			![...word].length ||
			[...word].length !== 1 ||
			!reading ||
			reading.startsWith("~")
		)
			continue;
		if (!/^\p{Script=Han}$/u.test(word)) continue;
		const set = readings.get(word) || new Set();
		set.add(reading);
		readings.set(word, set);
	}
	let zeroFrequencyCharacters = 0;
	for (const line of read(
		"scripts/data/benchmark-character-frequency.tsv",
	).split(/\r?\n/u)) {
		if (!line || line.startsWith("#")) continue;
		const [text, raw] = line.split("\t");
		const weight = Number(raw);
		if (!Number.isFinite(weight) || weight < 0)
			throw Error(`invalid character frequency: ${text}`);
		if (!weight) {
			zeroFrequencyCharacters++;
			continue;
		}
		tasks.push({
			id: text,
			text,
			length: 1,
			weight,
			readings: [...(readings.get(text) || [])],
		});
	}
	tasks.sort(
		(a, b) =>
			Math.min(a.length, 5) - Math.min(b.length, 5) ||
			b.weight - a.weight ||
			a.id.localeCompare(b.id, "en"),
	);
	const classes = Array.from({ length: 5 }, () => ({
		tasks: 0,
		mass: 0,
		weightedLength: 0,
	}));
	for (const t of tasks) {
		const c = classes[Math.min(t.length, 5) - 1];
		c.tasks++;
		c.mass += t.weight;
		c.weightedLength += t.length * t.weight;
	}
	const contract = {
		version: "CKT6-production-text-tasks-v1",
		frequencyPolicy:
			"positive frozen character frequency; max base dictionary frequency per text; all dictionary readings allowed; independent submission",
		sourceHashes: hashes,
		zeroFrequencyCharacters,
		classes,
	};
	const taskHash = crypto
		.createHash("sha256")
		.update(JSON.stringify({ contract, tasks }))
		.digest("hex");
	const manifest = { ...contract, taskHash, tasks };
	fs.mkdirSync(output, { recursive: true });
	fs.writeFileSync(
		path.join(output, "tasks.json"),
		JSON.stringify(manifest) + "\n",
	);
	const coverage = { taskHash, classes, schemes: {} };
	for (const s of SCHEMES) {
		const file = path.join(observations, `${s}-validated-alternatives.json`);
		if (!fs.existsSync(file)) {
			coverage.schemes[s] = { missingObservationFile: true };
			continue;
		}
		const source = fs.readFileSync(file);
		const available = new Map(JSON.parse(source).alternatives);
		const rows = classes.map((c) => ({
			observedTasks: 0,
			observedMass: 0,
			totalTasks: c.tasks,
			totalMass: c.mass,
		}));
		let unsupportedPhysical = 0;
		for (const t of tasks) {
			const paths = available.get(t.text);
			if (!paths?.length) continue;
			const c = rows[Math.min(t.length, 5) - 1];
			c.observedTasks++;
			c.observedMass += t.weight;
			for (const p of paths) {
				try {
					physicalSequence(p.displayCode, p.instant);
				} catch {
					unsupportedPhysical++;
				}
			}
		}
		coverage.schemes[s] = {
			sourceSha256: crypto.createHash("sha256").update(source).digest("hex"),
			classes: rows.map((c) => ({
				...c,
				massCoverage: c.observedMass / c.totalMass,
			})),
			unsupportedPhysical,
		};
	}
	fs.writeFileSync(
		path.join(output, "coverage.json"),
		JSON.stringify(coverage, null, 2) + "\n",
	);
	console.log(
		JSON.stringify(
			{ taskHash, tasks: tasks.length, classes, coverage: coverage.schemes },
			null,
			2,
		),
	);
	return manifest;
}
module.exports = {
	wordTasks,
	physicalSequence,
	motorCost,
	freeze,
	ENGINEERING_SCENARIOS,
	SCHEMES,
};
if (require.main === module) {
	const [
		root = path.resolve(__dirname, "../.."),
		observations = path.join(root, "output/ckt-v6-multidomain-v1"),
		output = path.join(root, "output/ckt-v6-production-v1"),
	] = process.argv.slice(2);
	freeze(path.resolve(root), path.resolve(observations), path.resolve(output));
}
