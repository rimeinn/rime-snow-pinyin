export const easyShortcutFrequencyFloor = 100_000;

// 人工审阅的小词表。枚举式「三是」等不因语料权重高而纳入。
const approved = new Set(
	`
不是 但是 还是 就是 可是 只是 也是 而是 都是 总是 若是 更是 凡是 老是 便是 算是 像是 全是
我是 你是 他是 她是 它是 您是
是的 我的 你的 他的 她的 它的 来了 去了 好的 有的 没了 过了
人人 一一
`
		.trim()
		.split(/\s+/u),
);

export function eligibleEasyShortcut(word: string, weight: number): boolean {
	return (
		approved.has(word) &&
		Number.isFinite(weight) &&
		weight >= easyShortcutFrequencyFloor
	);
}
