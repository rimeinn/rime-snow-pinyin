import assert from "node:assert/strict";
import {
	reviewFirst,
	reviewMenu,
	reviewPools,
	type ReviewSchema,
} from "./connector-review";
import {
	confirmedHan,
	type StageObservation,
} from "./connector-stage-observations";
import type { StageSlot, StageAssignment } from "./connector-stage-review";

/** 固定 [ 的重复入口是保留语义的别名，不能因归属去重让运行时改选。 */
export function jointOwnershipText(
	slots: readonly StageSlot[],
	selected: readonly StageAssignment[],
) {
	const brackets = slots
		.filter((slot) => slot.stage === "bracket")
		.map((slot) => {
			assert(
				slot.fixed && slot.candidates.length === 1,
				"[ 必须有实测固定结果",
			);
			return {
				code: slot.code,
				word: slot.candidates[0].word,
				cost: slot.cost,
			};
		});
	const rows = [
		...selected.filter((entry) => entry.stage === "uppercase"),
		...brackets,
	];
	assert.equal(
		new Set(rows.map((entry) => entry.code)).size,
		rows.length,
		"归属入口重复",
	);
	// load() 的 words[word] 后写覆盖前写；别名均保留 codes，最短归属最后写入。
	return rows
		.sort((a, b) => b.cost - a.cost || a.code.localeCompare(b.code))
		.map((entry) => `${entry.code}\t${entry.word}\t${entry.cost - 1}\n`)
		.join("");
}

/** 对照运行时实际读取的有界索引；不把词库预测冒充原生路径观测。 */
export function visibleConnectorIndex(text: string) {
	const result = new Map<string, Array<{ word: string; tier: number }>>();
	for (const line of text.split(/\r?\n/)) {
		if (!line || line.startsWith("#")) continue;
		const [code, tier, word, weight, side, next, ...rest] = line.split("\t");
		assert(
			code &&
				/^\d+$/.test(tier) &&
				word &&
				weight &&
				side === "post" &&
				/^[aeuio-]+$/.test(next) &&
				rest.length === 0,
			`未知索引格式：${line}`,
		);
		const entries = result.get(code) ?? [];
		if (!entries.length || entries[0].tier === Number(tier))
			entries.push({ word, tier: Number(tier) });
		result.set(code, entries);
	}
	return result;
}

export function jointMatchedSlots(
	config: ReviewSchema,
	indexes: ReadonlyMap<string, string>,
	bracket: ReadonlyMap<string, StageObservation>,
) {
	assert.equal(
		Object.keys(config.owners).length,
		0,
		"联合分配禁止带入旧二三简归属",
	);
	const slots: StageSlot[] = [];
	const missingFallbacks: string[] = [];
	const unavailableBrackets: string[] = [];
	let verifiedMenus = 0;
	for (const [key, setting] of Object.entries(config.keys)) {
		const text = indexes.get(key);
		assert(text !== undefined, `缺运行时索引：${key}`);
		const index = visibleConnectorIndex(text),
			pool = reviewPools(config, key);
		for (const core of config.coreCodes.filter((code) => code.length === 2)) {
			const code = core + key.toUpperCase();
			const menu = reviewMenu(pool, setting, core);
			assert.deepEqual(
				menu.map((entry) => ({ word: entry.word, tier: entry.tier })),
				index.get(core) ?? [],
				`词库模型与运行时索引不同：${code}`,
			);
			verifiedMenus++;
			if (key === "[") {
				const raw = bracket.get(code),
					end = bracket.get(code + " ");
				assert(raw && end, `缺二键[观测：${code}`);
				if (raw.commit || !raw.candidates[0]?.comment.startsWith("__")) {
					unavailableBrackets.push(code);
					continue;
				}
				const word = raw.candidates[0].text;
				assert.equal(confirmedHan(end), word, `[ 没有完整确认：${code}`);
				if (menu.length)
					assert.equal(
						reviewFirst(menu, core, key, config)?.word,
						word,
						`[ 模型首选不符：${code}`,
					);
				slots.push({
					stage: "bracket",
					code,
					cost: 4,
					fixed: true,
					candidates: [{ word, rank: 0 }],
				});
			} else if (menu.length) {
				slots.push({
					stage: "uppercase",
					unassignedWord: menu[0].word,
					code,
					cost: 5,
					candidates: menu
						.filter(
							(entry) =>
								!config.easy[entry.word] || config.easy[entry.word] === code,
						)
						.map((entry, rank) => ({ word: entry.word, rank })),
				});
			} else missingFallbacks.push(code);
		}
	}
	return { slots, missingFallbacks, unavailableBrackets, verifiedMenus };
}

/** 无索引入口必须逐条观测；不能从另一个尾字键推导默认组合。 */
export function observedFallbackSlots(
	config: ReviewSchema,
	codes: readonly string[],
	observed: ReadonlyMap<string, StageObservation>,
) {
	const slots: StageSlot[] = [];
	const unavailable: string[] = [];
	assert.equal(new Set(codes).size, codes.length, "默认追加请求重复");
	for (const code of codes) {
		assert(/^[a-z]{2}[A-Z]$/.test(code), `非二键默认入口：${code}`);
		const key = code.slice(-1).toLowerCase(),
			setting = config.keys[key];
		assert(setting, `未知默认键：${key}`);
		const raw = observed.get(code),
			end = observed.get(code + " ");
		assert(raw && end, `缺默认追加观测：${code}`);
		if (raw.commit || !raw.candidates[0]?.comment.startsWith("__")) {
			unavailable.push(code);
			continue;
		}
		const word = raw.candidates[0].text;
		assert(
			word.endsWith(setting.default) && word.length > setting.default.length,
			`默认尾字不符：${code}`,
		);
		assert.equal(confirmedHan(end), word, `默认追加未完全确认：${code}`);
		slots.push({
			stage: "uppercase",
			code,
			cost: 5,
			fixed: true,
			candidates: [{ word, rank: 0 }],
		});
	}
	return { slots, unavailable };
}
