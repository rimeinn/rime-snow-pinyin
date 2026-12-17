"use strict";
// Same six-slot/120-candidate contract as lengthBalanceRows, on numeric IDs.
function balanceIds(rows, lengths) {
	const result = [];
	for (let offset = 0; offset < rows.length; offset += 120) {
		let rest = rows.slice(offset, offset + 120);
		while (rest.length) {
			const count = rest.length,
				size = Math.min(6, count),
				groups = new Int8Array(count),
				available = [0, 0, 0],
				have = [0, 0, 0],
				targets = [0, 0, 0],
				selected = new Uint8Array(count);
			for (let i = 0; i < count; i++) {
				const n = lengths[rest[i]],
					g = n === 2 ? 0 : n === 3 ? 1 : n >= 4 ? 2 : -1;
				groups[i] = g;
				if (g >= 0) available[g]++;
				if (i < size) {
					selected[i] = 1;
					if (g >= 0) have[g]++;
				}
			}
			let slots = Math.min(size, available[0] + available[1] + available[2]);
			while (slots-- > 0) {
				let best = -1;
				for (let g = 0; g < 3; g++)
					if (
						targets[g] < available[g] &&
						(best < 0 || targets[g] < targets[best])
					)
						best = g;
				if (best < 0) break;
				targets[best]++;
			}
			for (let g = 0; g < 3; g++)
				while (have[g] < targets[g]) {
					let replacement = -1;
					for (let i = size; i < count; i++)
						if (!selected[i] && groups[i] === g) {
							replacement = i;
							break;
						}
					if (replacement < 0) break;
					let displaced = -1;
					for (let i = size - 1; i >= 0; i--)
						if (
							selected[i] &&
							groups[i] >= 0 &&
							have[groups[i]] > targets[groups[i]]
						) {
							displaced = i;
							break;
						}
					if (displaced < 0) break;
					selected[displaced] = 0;
					selected[replacement] = 1;
					have[groups[displaced]]--;
					have[g]++;
				}
			const next = [];
			for (let i = 0; i < count; i++)
				if (selected[i]) result.push(rest[i]);
				else next.push(rest[i]);
			rest = next;
		}
	}
	return result;
}
module.exports = { balanceIds };
