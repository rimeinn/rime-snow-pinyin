"use strict";
const fs = require("node:fs");
const base = "output/ckt61-progressive",
	r = JSON.parse(fs.readFileSync(`${base}/final-timing.json`));
const read = (p) => JSON.parse(fs.readFileSync(p));
const med = (a) => a.map((s) => s.seconds).sort((a, b) => a - b)[1];
const pair = (k) =>
	Object.values(r.members).reduce((sum, m) => sum + med(m[k]), 0);
const old = med(r.ckt52),
	approx = pair("progressive"),
	full = pair("exact"),
	off = pair("unbalanced");
const names = { "rc26-shape": "冰雪鹤道", "rc26-tone": "冰雪鹤拼" };
const probes = Object.fromEntries(
	["default", "no-length-balance", "no-fix"].map((v) => [
		v,
		read(`${base}/dll/${v}.json`),
	]),
);
const production = r.production,
	audit = production.balanced[0].audit;
const lines = [
	"# CKT 6.1 Rust 退火近似、分页与本地 DLL 对照",
	"",
	"## 吞吐",
	"",
	"同一机器串行运行最终版本；各序列一次预热后三次恒等布局请求取中位数；另记录三个变化布局请求。不缓存最终得分。包含 Rust 请求临时集合析构，不包括启动、输入 JSON 解析或长期预编译。全量逐任务校验和剖析另跑，不混入普通计时。5.2 一次评两个成员，6.1 用两成员之和比较。",
	"",
	"| 实现 | 鹤道 | 鹤拼 | 双成员合计 | 相对旧 5.2 |",
	"| --- | ---: | ---: | ---: | ---: |",
	...[
		["完整 6.1 Rust", "exact"],
		["逐档近似＋均匀分页", "progressive"],
		["逐档近似，关闭分页", "unbalanced"],
	].map(
		([label, key]) =>
			`| ${label} | ${med(r.members["rc26-shape"][key]).toFixed(3)} s | ${med(r.members["rc26-tone"][key]).toFixed(3)} s | ${pair(key).toFixed(3)} s | ${(pair(key) / old).toFixed(2)}× |`,
	),
	`| 旧 5.2 Rust | 同请求 | 同请求 | ${old.toFixed(3)} s | 1× |`,
	"",
	`均匀分页近似相对完整版本减少 ${(100 * (1 - approx / full)).toFixed(1)}% 耗时；已回到同一数量级，仍比旧 5.2 慢 ${(approx / old).toFixed(2)} 倍，不能称为追平。分页开关的同轮中位数差 ${(1000 * (approx - off)).toFixed(1)} ms（开启减关闭，双成员）；开关同时改变逐档完成顺序和剩余工作量，且存在机器波动，差值不等于排序函数的纯成本。单独剖析中分页约为每成员几十毫秒。分页保持六槽、120 候选批次，单一词长组直接跳过重排；399 个随机桶的结果校验与 JS 参考相同。`,
	"",
	`声母／韵母三个变化布局的双成员倍率范围 ${Math.min(...r.ckt52Changed.map((s, i) => Object.values(r.members).reduce((sum, m) => sum + m.changed[i].seconds, 0) / s.seconds)).toFixed(2)}–${Math.max(...r.ckt52Changed.map((s, i) => Object.values(r.members).reduce((sum, m) => sum + m.changed[i].seconds, 0) / s.seconds)).toFixed(2)}；这些是单次观测，不是充分采样的吞吐保证。普通进程峰值 ${Math.max(...Object.values(r.members).flatMap((m) => m.progressive.map((s) => s.memory.peakMiB))).toFixed(1)} MiB。`,
	"",
	"八个生产布局、每份 366830 个目标都逐字段对照已有逐档近似审计（选码、排名、辅数、键数、运动、认知、一简标记），相对容差 1e-10。原有正式目标改成允许 ABA 的近似时必须单独命名并重算经典分母，不能复用完整模型分数。",
	"",
	"## 补齐生产竞争项后的诊断",
	"",
	`生产修正输入严格验证 ABA 归属键，附带现有标准两键单字路径上的固顶，并增加训练范围三四字词的声辅声竞争（本轮记录 520558 条添加操作；会在桶内去重）。声辅声只进竞争，不作为目标可选省键路径。该变体鹤道单成员均匀分页开启 ${med(production.balanced).toFixed(3)} s、关闭 ${med(production.unbalanced).toFixed(3)} s，差 ${(1000 * (med(production.balanced) - med(production.unbalanced))).toFixed(1)} ms；这份新输入与上表冻结基线分开报告。`,
	"",
	"该输入的 366830 目标／2567810 个输出字段也已与 JS 近似独立参考一致；生产修正并非已与真实引擎全库等价。归属和标准编码固顶来自冻结生产表，移动或合并物理组时并不自动重新优化简码归属。",
	"",
	`两个诊断目标的近似选路：比 ${audit.find((a) => a.task === 66).outcome[0]}／第 ${audit.find((a) => a.task === 66).outcome[1]}；时区 ${audit.find((a) => a.task === 9415).outcome[0]}／第 ${audit.find((a) => a.task === 9415).outcome[1]}。时区仍走末档是已接受的逐档停止近似，不能解释成真实用户必须补到末档。`,
	"",
	"## 空用户词典的本地 DLL 事实",
	"",
	`按用户明确指示在本机运行 DLL，使用独立临时部署、禁用全部用户词典和学习、每条输入重新键入；不读写正在使用的 Rime 用户目录，不运行 Mira，也未启动 GitHub Actions。DLL 为 ${probes["no-fix"].dll}，SHA-256 ${probes["no-fix"].dllSha256}。`,
	"",
	"| 输入 | 默认首页 | 关闭均匀分页首页 |",
	"| --- | --- | --- |",
	...["vifp", "vifpo", "bi", "vivioo"].map(
		(code) =>
			`| ${code} | ${probes.default.rows.find((s) => s.code === code).candidates.join("、")} | ${probes["no-length-balance"].rows.find((s) => s.code === code).candidates.join("、")} |`,
	),
	"",
	"结论：用户观察可在空学习环境复现。vifp 的时区被均匀分页挤出首页，关闭后恢复第五；vifpo 默认第三。四字词商业发票、社会分配等来自声辅声竞争，旧静态池未纳入它们，所以之前『这里没有混合词长』的推断不适用于生产。已补到新诊断输入中，但训练词库仍按 base＋99%，与生产完整词库不完全相同。",
	"",
	"比在 bi 默认首选，关闭固顶过滤器仍首选。故生产行为不仅能由固定表解释，还包含真实翻译／读音质量与单字优先级等处理；旧模型把被等低概率兼读按整字频率参与 bi 桶，与实际排序不同。此次标准两键固顶诊断使比回到 bi，并不宣称全面解决所有单字兼读概率建模。",
	"",
	"## 使用",
	"",
	"构建命令见 scripts/experiments/ckt61-rust/README.md。prepare-ckt61-progressive.ts <方案ID> --sbs-competition 生成新输入；二进制第五参数可传 scripts/data/ckt61-search-approximation.json，使普通 JSONL 布局请求默认使用逐档近似、ABA、均匀分页、标准两键固顶和 Shift=0。五轨归一必须用同一输入政策和参数重新评经典键道／三拼；本轮没有启动退火。",
	"",
	"benchmark-ckt61-progressive.ts 校验旧审计并计时，benchmark-ckt61-progressive-final.ts 做同轮对照，validate-ckt61-progressive-production.ts 验证生产修正输入。probe-ckt61-dll.ts default／no-length-balance／no-fix 分别采集隔离 DLL 环境；report-ckt61-progressive.js 汇总本报告。",
	"",
];
fs.writeFileSync(`${base}/report.md`, lines.join("\n"));
console.log(lines.join("\n"));
