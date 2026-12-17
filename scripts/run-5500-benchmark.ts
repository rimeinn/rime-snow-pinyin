import { spawnSync } from "node:child_process";
import { ROOT, rootPath } from "./lib/paths";

const args = process.argv.slice(2);
if (args.includes("--help")) {
	console.log(
		"当前十二方案 5500 字：bun scripts/run-5500-benchmark.ts [--output-dir 目录]\n真实后继边界、段尾确认及独立回放；按输入摘要自动恢复。\n按方案恢复：pwsh -NoProfile -File scripts/experiments/run-current-5500.ps1 -Schemes <评测ID>",
	);
} else {
	const command = "pwsh";
	const forwarded = [
		"-NoProfile",
		"-File",
		rootPath("scripts/experiments/run-current-5500.ps1"),
	];
	for (let index = 0; index < args.length; index++) {
		if (args[index] !== "--output-dir" || !args[index + 1])
			throw new Error(
				`未知参数或缺少值：${args[index]}；使用 --help 查看当前真实按键入口。`,
			);
		forwarded.push("-OutputBase", args[++index]);
	}

	const result = spawnSync(command, forwarded, {
		cwd: ROOT,
		stdio: "inherit",
		env: process.env,
		windowsHide: true,
	});
	if (result.error) throw result.error;
	if (result.signal) throw new Error(`5500 字评测被信号 ${result.signal} 中断`);
	process.exitCode = result.status ?? 1;
}
