"use strict";

// <=6 delegates verbatim to CKT 5.2. Longer codes extend its tail-block
// assumption: each block adds up to three intervals and shares one boundary key.
function extendBlockMotor(snapshot, profile, legacy, block) {
	const keys = [...snapshot.keys];
	const index = Object.fromEntries(keys.map((key, i) => [key, i]));
	const tables = Object.fromEntries(
		["L4i1", "L4i2", "L4i3"].map((role) => {
			const bytes = Buffer.from(profile.errorTables[role].base64, "base64");
			return [
				role,
				new Float32Array(
					bytes.buffer.slice(
						bytes.byteOffset,
						bytes.byteOffset + bytes.byteLength,
					),
				),
			];
		}),
	);
	function at(role, code) {
		let offset = 0;
		for (const key of code) offset = offset * keys.length + index[key];
		return tables[role][offset];
	}
	return (code) => {
		if (code.length <= 6) return block(code);
		const base = legacy(code);
		if (!base) return base;
		const prefix = block.risk(code.slice(0, 4));
		let tailSuccess = 1;
		for (let start = 3; start < code.length - 1; start += 3)
			tailSuccess *= block.risk(code.slice(start, start + 4)).success;
		const incrementalErrorProbability = prefix.success * (1 - tailSuccess);
		const anchoredErrorSum = prefix.errorSum + incrementalErrorProbability;
		let oldErrorSum = at("L4i1", code.slice(0, 3)) + at("L4i3", code.slice(-3));
		for (let i = 0; i <= code.length - 4; i++)
			oldErrorSum += at("L4i2", code.slice(i, i + 4));
		const errorCorrectionMs =
			profile.errorRecoveryMs * (anchoredErrorSum - oldErrorSum);
		return {
			...base,
			upperMs: base.upperMs + errorCorrectionMs,
			legacyUpperMs: base.upperMs,
			errorCorrectionMs,
			oldErrorSum,
			anchoredErrorSum,
			incrementalErrorProbability,
			success: prefix.success * tailSuccess,
			inferredTimingMs: base.upperMs - profile.errorRecoveryMs * oldErrorSum,
			anchoredErrorCostMs: profile.errorRecoveryMs * anchoredErrorSum,
			continuationModel: "four-prefix-overlapping-tail-blocks-v1",
		};
	};
}
module.exports = { extendBlockMotor };
