"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const {
	motorCost,
	physicalSequence,
	ENGINEERING_SCENARIOS,
} = require("./ckt_v6_production.js");

/** Old tables are motor-plus-error equivalents, not measured elapsed latency. */
function loadMotor(benchmark, { blockError = false, calibration = null } = {}) {
	const modelPath = path.join(benchmark, "tools/ckt_v4_model.js");
	const loaderPath = path.join(benchmark, "tools/score_completion_ckt_v4.js");
	const tablePath = path.join(
		benchmark,
		"tools/ckt_v4_upstream_role_tables.json",
	);
	const htmlPath = path.join(benchmark, "a7_CKT_R11.html");
	const model = require(modelPath);
	const snapshot = JSON.parse(fs.readFileSync(tablePath, "utf8"));
	const extensionMaps = calibration
		? calibration.extensionMaps
		: require(loaderPath).loadPayload(htmlPath).ckt.calibration.extension_maps;
	const files = [modelPath, loaderPath, tablePath, htmlPath];
	let native = model.upstreamMotor(snapshot);
	let scalarNative = null;
	if (blockError) {
		const blockPath = path.join(benchmark, "tools/ckt_block_error.js");
		const profilePath = path.join(
			benchmark,
			"research/.cache/ckt-long-code-audit-20261118/error-profile-all-roles.json",
		);
		const profile = JSON.parse(fs.readFileSync(profilePath, "utf8"));
		const block = require(blockPath).blockErrorMotor(snapshot, profile, {
			tailMode: "block",
		});
		scalarNative = require("./ckt61-fast-motor.js").fastMotor(
			snapshot,
			profile,
		);
		native = require("./ckt61-block-motor.js").extendBlockMotor(
			snapshot,
			profile,
			native,
			block,
		);
		files.push(
			blockPath,
			profilePath,
			path.join(benchmark, "tools/ckt_long_continuation.js"),
			path.join(__dirname, "ckt61-block-motor.js"),
		);
	}
	const projected = model.projectedMotor(native, snapshot.keys, extensionMaps);
	const hashes = Object.fromEntries(
		files.map((file) => [
			file,
			crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex"),
		]),
	);
	if (calibration && calibration.htmlHash !== hashes[htmlPath])
		throw Error("stale motor projection calibration");
	return {
		scalarNative,
		native,
		calibration: { extensionMaps, htmlHash: hashes[htmlPath] },
		projected,
		newProjector: () =>
			model.projectedMotor(native, snapshot.keys, extensionMaps),
		hashes,
		upstreamCommit: snapshot.commit,
		definition: blockError
			? "CKT5.2 block error exact through six keys; overlapping tail blocks beyond six; engineering onset/Space/Shift/selection action"
			: "upstream N-1 motor-plus-error intervals + engineering onset/Space/Shift/selection action",
	};
}
function sensitivityScenarios() {
	const result = { ...ENGINEERING_SCENARIOS };
	// Joint low/high alone can hide cancellations: vary each fee independently too.
	for (const field of Object.keys(ENGINEERING_SCENARIOS.central)) {
		for (const endpoint of ["low", "high"])
			result[`${field}-${endpoint}`] = {
				...ENGINEERING_SCENARIOS.central,
				[field]: ENGINEERING_SCENARIOS[endpoint][field],
			};
	}
	return result;
}
function evaluateMotorPath(p, motor, parameters) {
	const events = physicalSequence(p.displayCode, p.instant);
	if (p.submissionKeys !== undefined && events.length !== p.submissionKeys)
		throw Error(
			`physical count mismatch ${p.displayCode}: ${events.length} != ${p.submissionKeys}`,
		);
	return { events, motorMs: motorCost(events, motor.projected, parameters) };
}
module.exports = { loadMotor, sensitivityScenarios, evaluateMotorPath };
