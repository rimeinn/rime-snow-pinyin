"use strict";
// Intermediate AUA candidates can alter subsequent first-choice history, even
// when AUA is excluded from scoreable routes. Match shortcut_priority/protect.
function abaCode(code) {
	return /^[b-df-hj-np-tv-z][aeuio][b-df-hj-np-tv-z]$/.test(code);
}
function protectAba(values, code, owners, selected) {
	const blocked = (id) =>
		selected.has(code)
			? selected.get(code) !== id
			: owners.has(id) && owners.get(id) !== code;
	if (values.length && blocked(values[0])) {
		const index = values.findIndex((id) => !blocked(id));
		if (index > 0) {
			values = values.slice();
			values.unshift(...values.splice(index, 1));
		}
	}
	return values;
}
module.exports = { abaCode, protectAba };
