import { preferredEverydayWords } from "../固顶选优策略";

// Explicit, reviewable vocabulary preference; no substring-based POS guessing.
// Weights are system dictionary weights, not measured usage probabilities.
import {
	bookishLogicalWords,
	highFreqBidirectionalWords,
	logicalShortcutWords,
	posteriorOrNominalLogicalWords,
	posteriorScopeWords,
	reviewedEverydayFunctionalWords,
} from "./functional-vocabulary";
export { logicalShortcutWords } from "./functional-vocabulary";

const baseEverydayShortcutWords = new Set([
	...preferredEverydayWords,
	...`特殊 本质 反例 条件 前提 结论 原因 关系 方式 方法 程度 范围 意义 作用`.split(
		/\s+/u,
	),
	...`知道 明白 理解 了解 记得 忘记 感觉 希望 需要 想要 愿意 打算 准备 开始 结束 完成
 发现 看到 听到 找到 找出 看看 试试 试用 使用 测试 检查 确认 修改 调整 更改 增加 减少
 保留 删除 输入 输出 显示 选择 取消 返回 恢复 保存 帮忙 帮助 解决 处理 问题 答案
 时间 时候 今天 明天 昨天 目前 刚才 现在 一会 一下 一点 一些 一种 一个 两个 每个
 事情 东西 地方 大家 别人 自己 我们 你们 他们 觉得 不错 不好 很好 好像 好些 稍等
 请问 谢谢 抱歉 没事 不行 不对 没错 行吗 好吗 好吧 对吧 是吗 行了 好了`
		.trim()
		.split(/\s+/u),
]);

export const everydayShortcutWords = new Set([
	...baseEverydayShortcutWords,
	...reviewedEverydayFunctionalWords,
]);

export function shortcutPreference(
	word: string,
): "logical" | "everyday" | "other" {
	return logicalShortcutWords.has(word)
		? "logical"
		: everydayShortcutWords.has(word)
			? "everyday"
			: "other";
}

// 还原雾凇词库多字词的非线性权重分段：
// - < 500,000：次高频区，约按 2000 倍缩放到 0..250；
// - 500,000..510,500：核心高频区，真实频次加上了 500,000 常数偏移（250..10,500）；
// - > 510,500：少数手工同音调权词（如 公司/苹果/实现），压缩至合理高频区间，避免异常碾压前置词。
export function effectiveWordWeight(weight: number): number {
	if (weight <= 0) return 0;
	if (weight < 500_000) return weight / 2000;
	if (weight <= 510_500) return Math.max(250, weight - 500_000);
	return Math.min(2000, 800 + Math.log10(weight / 510_500) * 800);
}

// 多字词采用正交两维乘积期望省键模型（EKS）：sqrt(effectiveWordWeight) × M_pos(p_pre) × M_everyday。
// - 位置维 M_pos 按可顶 3 码相对常规 4 码的期望省键归一化：强前置 1.60、双向核心 1.25、中性 1.00、纯后置 0.85；
// - 日常维 M_everyday 校正单语料新闻偏差（纯后置范围词不叠加）：日常核心 1.35、非日常／书面 1.00。
// 一简直接比较上游字音权重，不调用此函数；不可顶单字（普通二码／三码）按线性字频区分现代核心（1.85×）、
// 偏书面功能字（1.28×）与普通实词／纯句末语气词（1.00×），避免书面虚字或已压过高频日常字（如「一」）。
export function shortcutScore(word: string, weight: number): number {
	if (word.length === 1) {
		if (weight < functionalFrequencyFloor || sentenceFinalCharacters.has(word))
			return weight;
		if (modernCoreFunctionalCharacters.has(word)) return weight * 1.85;
		if (bookishFunctionalCharacters.has(word)) return weight * 1.28;
		return weight;
	}
	const base = Math.sqrt(effectiveWordWeight(weight));
	if (weight < functionalFrequencyFloor) return base;
	if (posteriorScopeWords.has(word)) return base * 0.85;
	const category = shortcutPreference(word);
	const isStrongPre =
		category === "logical" && !posteriorOrNominalLogicalWords.has(word);
	const mPos = isStrongPre
		? 1.6
		: highFreqBidirectionalWords.has(word)
			? 1.25
			: 1.0;
	const isEveryday =
		everydayShortcutWords.has(word) ||
		highFreqBidirectionalWords.has(word) ||
		posteriorOrNominalLogicalWords.has(word) ||
		(isStrongPre && !bookishLogicalWords.has(word));
	const mEveryday = isEveryday ? 1.35 : 1.0;
	return base * mPos * mEveryday;
}

// 不可顶路径（二码声声词 SS）：采用同一 sqrt(eff) 基底与对称正交乘积。
// 二码打完须按空格或标点确认，更适合后置词（1.45×）、日常与高频实词（1.20×）；
// 强前置虚词按 0.38× 降权且不叠加日常度（sqrt 下等效约 7 倍频次门槛），主动让位给可顶的声辅辅（SBB）或声声辅（SSB）路径。
export function nonPoppingShortcutScore(word: string, weight: number): number {
	if (word.length === 1) return shortcutScore(word, weight);
	const base = Math.sqrt(effectiveWordWeight(weight));
	if (weight < functionalFrequencyFloor) return base;
	const isPosterior =
		posteriorScopeWords.has(word) || posteriorOrNominalLogicalWords.has(word);
	if (isPosterior) {
		return base * 1.45;
	}
	const category = shortcutPreference(word);
	if (category === "logical") {
		return base * 0.38;
	}
	const mEveryday =
		highFreqBidirectionalWords.has(word) || category === "everyday" ? 1.2 : 1.0;
	return base * mEveryday;
}

// Classification for audit only; never use this as a hard ordering tier.
export const functionalFrequencyFloor = 10_000;
export const sentenceFinalCharacters = new Set([..."吧吗呢啊呀嘛啦呗哟哦罢"]);
export const logicalCharacters = new Set([
	..."而且并或若如因故则但却仍乃及与于以由从向对为把被按据至自当虽即既只仅就才更最很太甚亦也又再还都全各每任无未非莫别勿能可须应该将会曾已正尚犹总常往渐越愈必竟便遂让使所之其此彼何怎哪谁几多少这那不前后内外上下中除随经沿靠离比替给用",
	..."得着到起里过等跟像凭趁连和第",
]);
// 偏书面／文言单字功能词：保留有限功能偏好（SR 1.28× / SB 1.15×），不与现代高频日常核心字同档。
export const bookishFunctionalCharacters = new Set([
	..."此彼其之所非无未若如因故则却仍乃及与于以由至自当虽即既仅甚亦任莫勿须曾尚犹常渐愈必竟便遂使经沿凭趁何且据",
]);
// 现代高频核心功能单字（含「一」「各」「往」「第」「把」「哪」「越」及常用代副词）：SR 1.85× / SB 1.30×。
export const modernCoreFunctionalCharacters = new Set([
	...[...logicalCharacters].filter(
		(char) => !bookishFunctionalCharacters.has(char),
	),
	..."一在有是没这那我你他她它先刚",
]);
export function functionalTier(word: string, weight: number): number {
	return weight >= functionalFrequencyFloor &&
		(word.length === 1
			? logicalCharacters.has(word)
			: logicalShortcutWords.has(word))
		? 1
		: 0;
}
export function compareFunctional(
	a: { word: string; weight: number },
	b: { word: string; weight: number },
): number {
	return (
		shortcutScore(b.word, b.weight) - shortcutScore(a.word, a.weight) ||
		b.weight - a.weight ||
		(a.word < b.word ? -1 : a.word > b.word ? 1 : 0)
	);
}
export function compareNonPoppingFunctional(
	a: { word: string; weight: number },
	b: { word: string; weight: number },
): number {
	return (
		nonPoppingShortcutScore(b.word, b.weight) -
			nonPoppingShortcutScore(a.word, a.weight) ||
		b.weight - a.weight ||
		(a.word < b.word ? -1 : a.word > b.word ? 1 : 0)
	);
}
