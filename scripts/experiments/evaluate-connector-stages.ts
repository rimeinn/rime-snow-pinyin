/** 离线阶段模型；不将旧固顶下的观测自动冒充无固顶基线。 */
import { readFileSync, writeFileSync } from "node:fs";
import { evaluateConnectorStages } from "../lib/connector-stage-review";
const [input, output] = process.argv.slice(2);
if (!input || !output)
	throw new Error("用法：evaluate-connector-stages.ts <输入.json> <输出.json>");
const data = JSON.parse(readFileSync(input, "utf8"));
if (data.baselineContract !== "observed-without-pending-fixed-v1")
	throw new Error("需要移除待定二三简固顶后的普通路径证据，禁止混用旧基线");
writeFileSync(
	output,
	JSON.stringify(
		evaluateConnectorStages(data.slots, data.baseline, data.segments),
		null,
		2,
	) + "\n",
);
