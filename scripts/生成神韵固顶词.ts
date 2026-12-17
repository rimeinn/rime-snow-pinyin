// 冰雪兰拼、冰雪兰道共用现行对齐器；历史固顶和评测来源只供审计，不参与选词。
import { readFileSync, writeFileSync } from "node:fs";
import { alignFixedContent } from "./align-fixed-with-sipin";
import { rootPath } from "./lib/paths";

const check = process.argv.includes("--check");
for (const file of ["snow_lanpin.fixed.txt", "snow_landao.fixed.txt"]) {
	const path = rootPath(file);
	const current = readFileSync(path, "utf8").replace(/\r\n/gu, "\n");
	const output = alignFixedContent(file, current);
	if (check) {
		if (current !== output)
			throw new Error(`${file} 未与通用字词策略和现行编码同步`);
	} else writeFileSync(path, output, "utf8");
	console.log(`${file}：${check ? "校验" : "生成"}完成`);
}
