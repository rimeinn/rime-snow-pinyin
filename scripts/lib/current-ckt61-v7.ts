import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rootPath } from "./paths";

export interface V7Track {
	motor: number;
	cognitive: number;
	mass: number;
	keys: number;
	aux: number;
	selections: number;
	tasks: number;
}
export interface V7Member {
	schema: string;
	name: string;
	layout: string;
	profile: string;
	policy: string;
	q: number[];
	tracks: V7Track[];
	feeComponents: number[][];
	score: number;
	scenarios: Record<string, number>;
}
export interface V7Data {
	version: string;
	correction: string;
	exeHash: string;
	sources: Record<string, string>;
	references: Record<string, { tracks: V7Track[]; feeComponents: number[][] }>;
	members: Record<string, V7Member>;
	layoutMembers: Record<string, string[]>;
	missing: Record<string, string>;
}

export function scoreV7(
	member: Pick<V7Member, "q" | "tracks">,
	references: V7Data["references"],
	multiplier = 1,
) {
	assert.equal(member.q.length, 5);
	assert.ok(Math.abs(member.q.reduce((a, b) => a + b, 0) - 1) < 1e-10);
	const cost = (track: V7Track) =>
		(track.motor + multiplier * track.cognitive) / track.mass;
	const first = references["classic-shape"].tracks.map(cost);
	const second = references["classic-tone"].tracks.map(cost);
	const baseline = first.map((value, i) => (value + second[i]) / 2);
	const raw = (costs: number[]) =>
		member.q.reduce(
			(sum, weight, i) => sum + weight * (costs[i] / baseline[i]) ** 4,
			0,
		) ** 0.25;
	return (10 * raw(member.tracks.map(cost))) / ((raw(first) + raw(second)) / 2);
}

export function loadCurrentV7(): V7Data {
	return JSON.parse(
		readFileSync(rootPath("scripts/data/current-ckt61-v7.json"), "utf8"),
	);
}

export function validateCurrentV7(
	data: V7Data,
	layoutIds: Record<string, string>,
) {
	assert.equal(data.version, "ckt61-progressive-annealing-v7");
	assert.equal(data.correction, "pair-reading-merge");
	assert.match(data.exeHash, /^[a-f0-9]{64}$/u);
	assert.deepEqual(
		Object.keys({ ...data.layoutMembers, ...data.missing }).sort(),
		Object.keys(layoutIds).sort(),
	);
	const idsInLayouts = Object.values(data.layoutMembers).flat();
	assert.equal(new Set(idsInLayouts).size, idsInLayouts.length);
	assert.deepEqual([...idsInLayouts].sort(), Object.keys(data.members).sort());
	for (const reference of Object.values(data.references))
		assert.equal(reference.tracks.length, 5);
	for (const [layout, ids] of Object.entries(data.layoutMembers)) {
		assert.ok(ids.length > 0);
		for (const id of ids) {
			const member = data.members[id];
			assert.equal(
				member.layout,
				layoutIds[layout],
				`${id} 的布局已变更，须重算 v7`,
			);
			assert.equal(member.tracks.length, 5);
			assert.equal(member.feeComponents.length, 5);
			for (let i = 0; i < 5; i++) {
				assert.ok(member.q[i] >= 0 && Number.isFinite(member.q[i]));
				for (const value of Object.values(member.tracks[i]))
					assert.ok(Number.isFinite(value) && value >= 0);
				assert.ok(member.tracks[i].mass > 0);
				assert.equal(member.feeComponents[i].length, 6);
				assert.ok(
					member.feeComponents[i].every(
						(value) => Number.isFinite(value) && value >= 0,
					),
				);
				const cognitive = member.feeComponents[i].reduce(
					(sum, value, j) => sum + value * [300, 300, 300, 600, 50, 300][j],
					0,
				);
				assert.ok(
					Math.abs(cognitive - member.tracks[i].cognitive) <=
						Math.max(0.01, Math.abs(cognitive) * 1e-12),
				);
			}
			for (const factor of [1, 2, 3, 5])
				assert.ok(
					Math.abs(
						scoreV7(member, data.references, factor) - member.scenarios[factor],
					) < 1e-10,
					`${id}/${factor}`,
				);
			assert.equal(member.score, member.scenarios[1]);
		}
	}
}

export function currentV7Metrics(data: V7Data) {
	const output: Record<string, Record<string, number | null>> = {};
	for (const [factor, key] of [
		[1, "cktV61"],
		[2, "cktV61CostDoubled"],
		[3, "cktV61CostTripled"],
		[5, "cktV61CostQuintupled"],
	] as const) {
		output[key] = {};
		for (const [layout, members] of Object.entries(data.layoutMembers))
			output[key][layout] =
				members.reduce(
					(sum, id) => sum + data.members[id].scenarios[factor],
					0,
				) / members.length;
		for (const layout of Object.keys(data.missing)) output[key][layout] = null;
	}
	return output;
}

const markdownTable = (headers: string[], rows: string[][]) =>
	[
		`| ${headers.join(" | ")} |`,
		`| ${headers.map(() => "---").join(" | ")} |`,
		...rows.map((row) => `| ${row.join(" | ")} |`),
	].join("\n");

export function renderV7Details(data: V7Data) {
	const members = Object.values(data.members);
	return [
		"### CKT 6.1 v7：当前方案成员与费用倍率",
		"以下每行是一套方案；总览中的无调布局值为形辅、调辅成员最终分数的算术平均。v7 已采用二字词同频读音流合并修正，五轨为单字、二／三／四字词和五字以上词。按各键域冻结 q 逐轨四次幂聚合，同一费用情景下经典键道／三拼的主分均值为 10；不同于 CKT 5.2 的四轨与各模式归一化，两个分数不能直接相减解释收益。倍率同时作用于候选和经典参考的六项认知费，运动项和已选路径不变。不追加统一首键、Space 或 Shift 费，也不计生产简码的额外记忆收益。",
		markdownTable(
			[
				"方案",
				"布局",
				"二／三／四字辅序",
				"CKT 6.1 v7",
				"认知费 ×2",
				"×3",
				"×5",
			],
			members.map((member) => [
				member.name,
				`\`${member.layout}\``,
				`\`${member.policy}\``,
				...[1, 2, 3, 5].map((factor) => member.scenarios[factor].toFixed(9)),
			]),
		),
		"首道 B04 没有同口径 v7 五轨原始统计，显示「—」；不以 v5.2 或旧 CKT 6.1 近似值代填。四拼、清韵、一拼也未参加这组模型比较。",
		"### CKT 6.1 v7：五轨成本与输入贡献",
		"成本为模型 ms，按各轨词频加权；有效成本＝运动＋认知。平均键数、辅键次数与选重率均除以本轨频重，q 为该键域的轨权重。模型词频、任务数、费用总量及原始来源摘要冻结在 scripts/data/current-ckt61-v7.json，可离线独立复算。",
		markdownTable(
			[
				"方案",
				"词长轨",
				"q",
				"目标数",
				"运动 ms",
				"认知 ms",
				"有效 ms",
				"平均键数",
				"平均辅键数",
				"选重率",
			],
			members.flatMap((member) =>
				member.tracks.map((track, i) => [
					member.name,
					["单字", "二字词", "三字词", "四字词", "五字及以上词"][i],
					member.q[i].toFixed(9),
					String(track.tasks),
					(track.motor / track.mass).toFixed(6),
					(track.cognitive / track.mass).toFixed(6),
					((track.motor + track.cognitive) / track.mass).toFixed(6),
					(track.keys / track.mass).toFixed(6),
					(track.aux / track.mass).toFixed(6),
					`${((100 * track.selections) / track.mass).toFixed(6)}%`,
				]),
			),
		),
	].join("\n\n");
}
