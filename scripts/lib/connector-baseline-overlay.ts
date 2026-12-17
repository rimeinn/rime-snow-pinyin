/** 仅供三套 21×26 大写连字研究：移除待分配固顶，不修改生产文件。 */
export const BASELINE_SCHEMAS = [
	"snow_hedao",
	"snow_hepin",
	"snow_huandao",
] as const;

const sections = new Set([
	"一级简码",
	"单字",
	"二简词",
	"声声辅简词",
	"数字",
	"字母",
]);

export function neutralFixed(source: string) {
	let section = "";
	const seen = new Set<string>();
	const output = ["# Research only: pending fixed assignments removed"];
	let removed = 0;
	let unpinned = 0;
	for (const line of source.split(/\r?\n/)) {
		if (!line.trim()) continue;
		if (line.startsWith("#")) {
			const label = line.slice(1).trim();
			if (sections.has(label)) {
				section = label;
				seen.add(label);
			} else if (section) throw new Error(`未知固顶分节：${line}`);
			continue;
		}
		const fields = line.split("\t");
		if (!section || fields.length !== 2)
			throw new Error(`无法分类固顶：${line}`);
		const [code, text] = fields;
		if (section === "一级简码") {
			if (!/^[a-z]$/.test(code) || !/^\p{Script=Han}$/u.test(text))
				throw new Error(`一简合同变化：${line}`);
			output.push(line);
		} else if (section === "数字" || section === "字母") {
			// ∅ 让自然首选填位，保留数字／字母原来的第 2、3 候选位置。
			const words = text.split(" ");
			const tail = words.slice(1);
			if (
				!/^[a-z]+$/.test(code) ||
				!/^(?:\p{Script=Han}|∅)$/u.test(words[0]) ||
				(section === "数字"
					? tail.length !== 1 || !/^\d+$/.test(tail[0])
					: tail.length !== 2 ||
						!/^[A-Z]$/.test(tail[0]) ||
						tail[1] !== tail[0].toLowerCase())
			)
				throw new Error(`字母／数字合同变化：${line}`);
			if (words[0] !== "∅") unpinned++;
			output.push(`${code}\t∅ ${tail.join(" ")}`);
		} else removed++;
	}
	if (seen.size !== sections.size) throw new Error("固顶分节不完整");
	return { text: output.join("\n") + "\n", removed, unpinned };
}

export function neutralOwnership(owners: string, easy: string) {
	// 保留空文件：load() 仍返回对象，才能继续装载一简 single_codes。
	// [ 的语义和连接索引不变；旧 [ 归属也不能冒充新基线上的完整观测。
	for (const line of owners.split(/\r?\n/).filter(Boolean))
		if (!/^[^\t]+\t[^\t]+\t\d+$/.test(line))
			throw new Error(`归属格式变化：${line}`);
	const retained = easy.split(/\r?\n/).filter((line) => {
		if (!line || line.startsWith("#")) return false;
		const [code, word, weight, mechanism, ...extra] = line.split("\t");
		if (!code || !word || !/^\d+$/.test(weight) || !mechanism || extra.length)
			throw new Error(`易记入口格式变化：${line}`);
		// 其余标点机制属于普通合法路径，保留其生产语义。
		return !/[A-Z\[]$/.test(code);
	});
	return { owners: "", easy: retained.join("\n") + "\n" };
}
