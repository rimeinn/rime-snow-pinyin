import assert from "node:assert/strict";
import {
	reviewFirst,
	reviewMenu,
	reviewPools,
	type ReviewSchema,
} from "./connector-review";
import type { BaselineRoute, StageSlot } from "./connector-stage-review";

export type StageObservation = {
	code: string;
	commit: string;
	preedit: string;
	candidates: Array<{ text: string; comment: string }>;
	traceSha256: string;
};

/** 对每条逐键菜单轨迹做正反序核验，不能只检查最终首选。 */
export function invariantObservations(
	forward: StageObservation[],
	reverse: StageObservation[],
	requested: string[],
) {
	const expected = new Set(requested);
	assert.equal(expected.size, requested.length, "请求包含重复编码");
	const index = (rows: StageObservation[]) => {
		assert.equal(rows.length, expected.size, "请求数量不完整");
		const map = new Map<string, StageObservation>();
		for (const row of rows) {
			assert(
				expected.has(row.code) && !map.has(row.code),
				`未知或重复观测：${row.code}`,
			);
			assert(
				/^[a-f0-9]{64}$/.test(row.traceSha256),
				`缺逐键轨迹摘要：${row.code}`,
			);
			map.set(row.code, row);
		}
		return map;
	};
	const a = index(forward),
		b = index(reverse);
	for (const [code, row] of a)
		assert.deepEqual(row, b.get(code), `正反序漂移：${code}`);
	return a;
}

export function confirmedHan(row: StageObservation | undefined) {
	return row &&
		/^\p{Script=Han}{1,5}$/u.test(row.commit) &&
		!row.preedit &&
		row.candidates.length === 0
		? row.commit
		: undefined;
}

/** 当前桶的阶段重分配输入。调用前必须验证来源覆盖层和正反序轨迹。 */
export function observedStageInputs(
	config: ReviewSchema,
	observed: ReadonlyMap<string, StageObservation>,
) {
	assert.equal(Object.keys(config.owners).length, 0, "禁止带入旧简词归属");
	const baseline: Array<BaselineRoute & { input: string }> = [];
	const slots: StageSlot[] = [];
	const mismatches: Array<{ code: string; expected?: string; actual: string }> =
		[];
	const unavailable: string[] = [];
	const get = (code: string) => {
		const row = observed.get(code);
		assert(row, `缺少请求：${code}`);
		return row;
	};
	for (const code of new Set([...config.codes, ";", "/"])) {
		assert(/^[a-z]+$|^[;/]$/.test(code), `普通路径含特殊机制：${code}`);
		for (const input of [code, code + " "]) {
			const word = confirmedHan(get(input));
			if (word)
				baseline.push({ word, cost: input.length, kind: "natural", input });
		}
		if (/^[a-z]$/.test(code)) {
			const word = confirmedHan(get(code + " "));
			if (word && [...word].length === 1)
				slots.push({
					stage: "one",
					code,
					cost: 2,
					fixed: true,
					candidates: [{ word, rank: 0 }],
				});
		}
	}
	for (const [key, setting] of Object.entries(config.keys)) {
		assert(key === "[" || /^[a-z]$/.test(key), `未知连接键：${key}`);
		const pool = reviewPools(config, key);
		for (const core of config.coreCodes) {
			const code = core + key.toUpperCase();
			const raw = get(code),
				end = get(code + " ");
			if (raw.commit || !raw.candidates[0]?.comment.startsWith("__")) {
				unavailable.push(code);
				continue;
			}
			const actual = raw.candidates[0].text;
			assert.equal(confirmedHan(end), actual, `连接没有完整确认：${code}`);
			const menu = reviewMenu(pool, setting, core);
			const fixed = key === "[" || menu.length === 0;
			if (menu.length) {
				const expected = reviewFirst(menu, core, key, config)?.word;
				if (expected !== actual) mismatches.push({ code, expected, actual });
			}
			// 默认追加锁定实测结果；固定 [ 不借候选避让改变是／上语义。
			const candidates = fixed
				? [{ word: actual, rank: 0 }]
				: menu
						.filter(
							(entry) =>
								!config.easy[entry.word] || config.easy[entry.word] === code,
						)
						.map((entry, rank) => ({ word: entry.word, rank }));
			slots.push({
				stage: key === "[" ? "bracket" : "uppercase",
				code,
				cost: core.length + (key === "[" ? 1 : 2) + 1,
				fixed,
				unassignedWord: actual,
				candidates,
			});
		}
	}
	return { baseline, slots, mismatches, unavailable };
}
