"use strict";
// Scalar equivalent of upstreamMotor + block-error continuation for native keys.
function fastMotor(snapshot, profile) {
	const size = snapshot.keys.length,
		index = new Int16Array(128).fill(-1);
	for (let i = 0; i < size; i++) {
		index[snapshot.keys.charCodeAt(i)] = i;
		index[snapshot.keys.toLowerCase().charCodeAt(i)] = i;
	}
	const decode = (spec) => {
		const b = Buffer.from(spec.base64, "base64");
		return new Float32Array(
			b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
		);
	};
	const timing = Object.fromEntries(
		snapshot.roles.map((r) => [r, decode(snapshot.tables[r])]),
	);
	const errors = Object.fromEntries(
		snapshot.roles.map((r) => [r, decode(profile.errorTables[r])]),
	);
	const at = (table, code, start, n) => {
		let offset = 0;
		for (let i = start; i < start + n; i++) {
			const k = index[code.charCodeAt(i)];
			if (k < 0 || k === undefined) throw Error("non-native motor key");
			offset = offset * size + k;
		}
		return table[offset];
	};
	const short = (code, start, n) =>
		n === 2
			? [at(errors.L2i1, code, start, 2)]
			: n === 3
				? [at(errors.L3i1, code, start, 3), at(errors.L3i2, code, start, 3)]
				: [
						at(errors.L4i1, code, start, 3),
						at(errors.L4i2, code, start, 4),
						at(errors.L4i3, code, start + 1, 3),
					];
	return (code) => {
		const n = code.length;
		if (n < 2) return 0;
		if (n === 2) return at(timing.L2i1, code, 0, 2);
		if (n === 3)
			return at(timing.L3i1, code, 0, 3) + at(timing.L3i2, code, 0, 3);
		let base = at(timing.L4i1, code, 0, 3) + at(timing.L4i3, code, n - 3, 3);
		for (let i = 0; i <= n - 4; i++) base += at(timing.L4i2, code, i, 4);
		if (n === 4) return base;
		let old = at(errors.L4i1, code, 0, 3) + at(errors.L4i3, code, n - 3, 3);
		for (let i = 0; i <= n - 4; i++) old += at(errors.L4i2, code, i, 4);
		const prefix = short(code, 0, 4);
		let prefixSuccess = 1,
			prefixSum = 0;
		for (const p of prefix) {
			prefixSuccess *= 1 - p;
			prefixSum += p;
		}
		let tail = 1;
		for (let i = 3; i < n - 1; i += 3) {
			let q = 1;
			for (const p of short(code, i, Math.min(4, n - i))) q *= 1 - p;
			tail *= q;
		}
		return (
			base +
			profile.errorRecoveryMs * (prefixSum + prefixSuccess * (1 - tail) - old)
		);
	};
}
module.exports = { fastMotor };
