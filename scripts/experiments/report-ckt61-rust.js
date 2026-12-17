"use strict";
const fs = require("node:fs"),
	path = require("node:path");
const out = "output/ckt61-rust";
const results = JSON.parse(fs.readFileSync(path.join(out, "results.json")));
const timing = JSON.parse(fs.readFileSync(path.join(out, "timing.json")));
const scores = JSON.parse(
	fs.readFileSync("output/ckt61-current/scores-profile.json"),
);
const median = (values) =>
	[...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const seconds = (samples) => median(samples.map((s) => s.seconds));
const ids = ["rc26-shape", "rc26-tone"];
const rust = ids.reduce((n, id) => n + seconds(timing[id].rust), 0);
const bun = ids.reduce((n, id) => n + seconds(timing[id].bun), 0);
const old = seconds(timing.ckt52);
const lines = [
	"# CKT 6.1 Rust 等价迁移与 5.2 对照（ABA 修正前历史结果）",
	"",
	"完整评估仍使用标准编码及加辅档位，一简按既定规则另计；未恢复记忆型简码。八方案五轨与既有 Bun 结果逐字段比较，相对容差 1e-10。鹤道、鹤拼另核验声母换位、韵母换位、联合换位和声母合并；恒等布局长词全量重建与复用结果相同。",
	"",
	"## 当前评分",
	"",
	"| 方案 | CKT 6.1 | Rust 恒等布局核验 |",
	"| --- | ---: | --- |",
	...scores.rows.map(
		(r) =>
			`| ${r.name} | ${r.score.toFixed(4)} | ${results[r.id] ? "通过" : "缺失"} |`,
	),
	"",
	"## 独立计时",
	"",
	"最终二进制、无并行构建或测试；串行、常驻、一次预热后三次普通恒等请求取中位数。Bun 包含显式 GC，Rust 包含请求临时集合析构，不包括启动和模板解析；两者均不缓存最终布局得分。5.2 一请求评两个成员，倍率使用 6.1 两成员之和。",
	"",
	"| 实现 | 鹤道／形辅 | 鹤拼／调辅 | 两成员合计 | 相对 5.2 |",
	"| --- | ---: | ---: | ---: | ---: |",
	`| 6.1 Bun | ${seconds(timing[ids[0]].bun).toFixed(3)} s | ${seconds(timing[ids[1]].bun).toFixed(3)} s | ${bun.toFixed(3)} s | ${(bun / old).toFixed(2)}× |`,
	`| 6.1 Rust | ${seconds(timing[ids[0]].rust).toFixed(3)} s | ${seconds(timing[ids[1]].rust).toFixed(3)} s | ${rust.toFixed(3)} s | ${(rust / old).toFixed(2)}× |`,
	`| 5.2 Rust | 共用一次请求 | 共用一次请求 | ${old.toFixed(3)} s | 1× |`,
	"",
	`同轮 Rust 相对 Bun 耗时减少 ${(100 * (1 - rust / bun)).toFixed(1)}%。Rust 双成员进程的峰值工作集分别为 ${ids.map((id) => Math.max(...timing[id].rust.map((s) => s.memory.peakMiB)).toFixed(1)).join("／")} MiB（包含初始化以来峰值，Windows GetProcessMemoryInfo）。直接移植并未消除算法和容器开销；不能把当前倍率解释为 CKT 6.1 公式的必然下界。`,
	"",
	"## 具体语义差异",
	"",
	"此前实时的例子已撤回：旧模板遗漏 viv 的 ABA 中间菜单。修正后 vivi／vivio／vivioo 排名为 4／3／1，选择 vivioo 首选；最新对照见 output/ckt61-aba/report.md。本报告其余分数和计时仅记录迁移时的旧模型。",
	"",
	"鹤道 dhu 的原顺序为「的、得、德」，dh 的首选是「的」。6.1 前缀后置得到「得、的、德」；若改为移除已解决的「的」，则剩「得、德」，「德」排名由第三变第二。首选提升在此相同，非首选选重成本不同。实际抽样与编码见 route-examples.json，来源为当前静态评分器，不是 librime 实测菜单。",
	"",
	"因此，应区分『不再为已解决任务求值』和『从其他任务的竞争桶删除该候选』。前者可做等价优化；后者改变模型。可按按键下界分档推进，保留候选，用所有更优档都不可能胜出的条件提前结束。不能只用第一次遇到首选就结束而忽略同等按键档位的运动成本平局规则。",
	"",
];
fs.writeFileSync(path.join(out, "report.md"), lines.join("\n"));
console.log(lines.join("\n"));
