import { allocateUnique } from "./shortcut-allocation";
import { reviewSegmentCost } from "./connector-review";

/** 层级是产品约束；成本只参与同层分配及收益计算，不能让后层反抢前层。 */
export const CONNECTOR_STAGES = [
	"one",
	"auxiliary",
	"bracket",
	"uppercase",
	"two",
	"three",
] as const;
export type ConnectorStage = (typeof CONNECTOR_STAGES)[number];
export type StageCandidate = { word: string; rank: number };
export type StageSlot = {
	stage: ConnectorStage;
	code: string;
	/** 已含 Shift、确认或选词；连续顶屏成本需另行验证，禁止混用口径。 */
	cost: number;
	/** 必须是合法的可见解析层与首个非空桶，不能借避让跨桶取词。 */
	candidates: StageCandidate[];
	/** 一简／声辅／[ 等已确定结果锁定；无匹配追加也保留组合语义。 */
	fixed?: boolean;
	/** 全部候选让位而无可替换首选时，运行时仍保留的原首选。 */
	unassignedWord?: string;
};
export type StageAssignment = {
	stage: ConnectorStage;
	code: string;
	cost: number;
	word: string;
};

export function allocateConnectorStages(slots: readonly StageSlot[]) {
	const selected: StageAssignment[] = [];
	const owners = new Map<string, StageAssignment>();
	const blocked: Array<{
		stage: ConnectorStage;
		code: string;
		words: string[];
	}> = [];
	const seenCodes = new Set<string>();
	for (const slot of slots) {
		if (
			!CONNECTOR_STAGES.includes(slot.stage) ||
			!slot.code ||
			seenCodes.has(slot.code)
		)
			throw new Error(`无效或重复入口：${slot.code}`);
		seenCodes.add(slot.code);
		if (slot.stage === "bracket" && !slot.fixed)
			throw new Error("[ 必须使用已确定的固定语义结果，不参与重筛");
		if (!Number.isInteger(slot.cost) || slot.cost < 1)
			throw new Error(`缺实际成本：${slot.code}`);
		if (slot.fixed && slot.candidates.length !== 1)
			throw new Error(`固定入口必须恰有一个已确定结果：${slot.code}`);
		for (const candidate of slot.candidates)
			if (
				!candidate.word ||
				!Number.isInteger(candidate.rank) ||
				candidate.rank < 0
			)
				throw new Error(`无效候选：${slot.code}`);
	}
	for (const stage of CONNECTOR_STAGES) {
		const group = slots.filter((slot) => slot.stage === stage);
		const record = (slot: StageSlot, word: string) => {
			const entry = { stage, code: slot.code, cost: slot.cost, word };
			owners.set(word, entry);
			selected.push(entry);
		};
		// 同层仍按成本，较长默认追加不能反抢较短匹配入口。
		for (const cost of [...new Set(group.map((slot) => slot.cost))].sort(
			(a, b) => a - b,
		)) {
			const tier = group.filter((slot) => slot.cost === cost);
			for (const slot of tier
				.filter((slot) => slot.fixed)
				.sort((a, b) => a.code.localeCompare(b.code))) {
				const word = slot.candidates[0].word;
				if (owners.has(word)) {
					blocked.push({ stage, code: slot.code, words: [word] });
					continue;
				}
				record(slot, word);
			}
			const movable = tier.filter((slot) => !slot.fixed);
			const byCode = new Map(movable.map((slot) => [slot.code, slot]));
			const plan = allocateUnique(
				new Map(movable.map((slot) => [slot.code, slot.candidates])),
				(code) => byCode.get(code)!.cost,
				(a, b) => a.rank - b.rank || a.word.localeCompare(b.word),
				new Set(owners.keys()),
			);
			for (const slot of movable) {
				const choice = plan.get(slot.code);
				if (choice) record(slot, choice.word);
				else
					blocked.push({
						stage,
						code: slot.code,
						words: slot.candidates.map((c) => c.word),
					});
			}
		}
	}
	return { selected, blocked };
}

export type BaselineRoute = {
	word: string;
	cost: number;
	/** natural：在不依赖待定二三简固顶的隔离配置下确认过的普通路径。 */
	kind: "natural" | "existing-fixed";
};

/** 归属去重不是删入口：没有可替换候选时，运行时仍输出原首选。 */
export function physicalStageRoutes(
	slots: readonly StageSlot[],
	selected: readonly StageAssignment[],
) {
	const byCode = new Map(selected.map((row) => [row.code, row]));
	return slots.flatMap((slot) => {
		const choice = byCode.get(slot.code);
		if (choice) return [choice];
		const word = slot.unassignedWord ?? slot.candidates[0]?.word;
		return word
			? [{ stage: slot.stage, code: slot.code, cost: slot.cost, word }]
			: [];
	});
}

/** 选桶阶段禁止把现有二三简固顶当成不可变的竞争约束。 */
export function stagedConnectorCosts(
	baseline: readonly BaselineRoute[],
	assignments: readonly StageAssignment[],
	through: ConnectorStage,
): Map<string, number> {
	const costs = new Map<string, number>();
	const add = (word: string, cost: number) => {
		if (!word || !Number.isInteger(cost) || cost < 1)
			throw new Error("无效路径成本");
		costs.set(word, Math.min(costs.get(word) ?? Infinity, cost));
	};
	const stop = CONNECTOR_STAGES.indexOf(through);
	if (stop < 0) throw new Error("未知分配阶段");
	for (const route of baseline) {
		if (route.kind !== "natural" && route.kind !== "existing-fixed")
			throw new Error("普通路径缺来源分类");
		if (route.kind === "natural") add(route.word, route.cost);
	}
	for (const entry of assignments)
		if (CONNECTOR_STAGES.indexOf(entry.stage) <= stop)
			add(entry.word, entry.cost);
	return costs;
}

export function evaluateConnectorStages(
	slots: readonly StageSlot[],
	baseline: readonly BaselineRoute[],
	segments: readonly string[],
) {
	const plan = allocateConnectorStages(slots);
	// 归属去重不是删除实测固定路径；默认追加和 [ 别名仍可实际输入。
	const physical = physicalStageRoutes(slots, plan.selected);
	const before = stagedConnectorCosts(baseline, physical, "bracket");
	const uppercase = stagedConnectorCosts(baseline, physical, "uppercase");
	const complete = stagedConnectorCosts(baseline, physical, "three");
	return {
		contract: "one-aux-bracket-uppercase-two-three-v1",
		status: "model-only-requires-final-runtime-validation",
		priority: CONNECTOR_STAGES,
		...plan,
		segments: segments.map((text) => {
			const beforeCost = reviewSegmentCost(text, before);
			const uppercaseCost = reviewSegmentCost(text, uppercase);
			return {
				text,
				before: beforeCost,
				uppercase: uppercaseCost,
				complete: reviewSegmentCost(text, complete),
				// 两侧必须完整覆盖；不能靠新入口填缺测制造收益。
				uppercaseGain:
					beforeCost === null || uppercaseCost === null
						? null
						: beforeCost - uppercaseCost,
			};
		}),
	};
}
