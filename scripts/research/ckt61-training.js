"use strict";
// Text mass is counted once. Distinct reading groups are separate scoring
// tasks; only explicitly documented neutral-tone variants share a best path.
function trainingWords(content, eligibility, neutralRows, exclusions) {
	const common = new Set(eligibility.commonPinyin),
		shapes = new Set(eligibility.shapeCharacters);
	const texts = new Map();
	for (const line of content.split(/\r?\n/)) {
		const [text, reading, raw] = line.split("\t"),
			weight = Number(raw);
		if (
			!reading ||
			!/^\p{Script=Han}{2,}$/u.test(text) ||
			!(weight > 0) ||
			!Number.isFinite(weight)
		)
			continue;
		const syllables = reading.split(" ");
		if (
			syllables.length !== [...text].length ||
			[...text].some((c) => !shapes.has(c)) ||
			syllables.some(
				(p) =>
					!/^[a-z]+[1-5]?$/.test(p) || !common.has(p.replace(/[1-5]$/, "")),
			)
		)
			continue;
		let item = texts.get(text);
		if (!item) {
			item = { text, length: syllables.length, readings: new Map() };
			texts.set(text, item);
		}
		item.readings.set(
			reading,
			Math.max(item.readings.get(reading) || 0, weight),
		);
	}
	const neutral = new Map(neutralRows);
	const all = [...texts.values()].map((item) => {
		const remaining = new Map(item.readings),
			groups = [];
		const variant = neutral.get(item.text);
		if (variant && remaining.has(variant)) {
			const equivalents = [...remaining.keys()].filter(
				(r) => r.replace(/[1-5]$/, "") === variant.replace(/[1-5]$/, ""),
			);
			groups.push({
				readings: equivalents,
				rawWeight: Math.max(...equivalents.map((r) => remaining.get(r))),
			});
			for (const r of equivalents) remaining.delete(r);
		}
		for (const [reading, weight] of remaining)
			groups.push({ readings: [reading], rawWeight: weight });
		return {
			text: item.text,
			length: item.length,
			weight: Math.max(...item.readings.values()),
			groups,
		};
	});
	const chosen = [],
		audit = [];
	for (const length of [2, 3, 4, 5]) {
		const rows = all
			.filter((t) => Math.min(t.length, 5) === length)
			.sort((a, b) => b.weight - a.weight || (a.text < b.text ? -1 : 1));
		const total = rows.reduce((s, t) => s + t.weight, 0),
			fraction = length === 3 || length === 4 ? 0.99 : 1;
		let mass = 0,
			count = 0;
		while (count < rows.length && mass < total * fraction)
			mass += rows[count++].weight;
		for (let i = 0; i < count; i++) chosen.push(rows[i]);
		audit.push({
			length,
			eligibleTexts: rows.length,
			selectedTexts: count,
			eligibleMass: total,
			selectedMass: mass,
			coverage: mass / total,
			cutoffWeight: rows[count - 1]?.weight,
		});
	}
	const tasks = [],
		competitors = [];
	for (const t of chosen) {
		competitors.push({
			text: t.text,
			length: t.length,
			weight: t.weight,
			readings: t.groups.flatMap((g) => g.readings),
		});
		if (
			(t.length === 2 && t.text.endsWith(exclusions.twoCharacterSuffix)) ||
			exclusions.exactTexts.includes(t.text)
		)
			continue;
		const sum = t.groups.reduce((s, g) => s + g.rawWeight, 0);
		for (let i = 0; i < t.groups.length; i++)
			tasks.push({
				id: `${t.text}\t${i}`,
				text: t.text,
				length: t.length,
				weight: (t.weight * t.groups[i].rawWeight) / sum,
				readings: t.groups[i].readings,
			});
	}
	return {
		tasks,
		competitors,
		audit,
		readingAudit: {
			multiGroupTexts: chosen.filter((t) => t.groups.length > 1).length,
			neutralMergedTexts: chosen.filter((t) =>
				t.groups.some((g) => g.readings.length > 1),
			).length,
			multiGroupExamples: chosen
				.filter((t) => t.groups.length > 1)
				.slice(0, 30),
		},
	};
}
module.exports = { trainingWords };
