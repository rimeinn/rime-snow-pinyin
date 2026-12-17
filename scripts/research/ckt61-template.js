"use strict";
const ALPHABET = "abcdefghijklmnopqrstuvwxyz";
// Frozen physical sound groups are movable independently: initial, final.
// Auxiliary and one-key fixed owners stay fixed. Group splitting is out of scope.
function symbolic(code, mainLength, wordLength) {
	return [...code]
		.map((key, i) => {
			let role = 2;
			if (i < mainLength)
				role = wordLength <= 2 ? i % 2 : wordLength === 3 && i === 3 ? 1 : 0;
			return String.fromCharCode(
				256 +
					ALPHABET.indexOf(key.toLowerCase()) +
					role * 26 +
					(key === key.toUpperCase() ? 78 : 0),
			);
		})
		.join("");
}
function validateLayout(layout) {
	for (const name of ["initial", "final"]) {
		if (typeof layout[name] !== "string" || !/^[a-z]{26}$/.test(layout[name]))
			throw Error(`invalid ${name} layout`);
	}
}
function decode(template, layout) {
	let code = "";
	for (let i = 0; i < template.length; i++) {
		let token = template.charCodeAt(i) - 256;
		const upper = token >= 78;
		if (upper) token -= 78;
		const role = Math.floor(token / 26),
			index = token % 26;
		const key = (
			role === 0 ? layout.initial : role === 1 ? layout.final : ALPHABET
		)[index];
		code += upper ? key.toUpperCase() : key;
	}
	return code;
}
module.exports = { ALPHABET, symbolic, decode, validateLayout };
