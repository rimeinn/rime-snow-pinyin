import { appendFileSync, existsSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";

export const schemes = [
	["snow_sipin", "冰雪四拼"],
	["snow_lanpin", "冰雪兰拼"],
	["snow_yipin", "冰雪一拼"],
	["snow_landao", "冰雪兰道"],
	["snow_qingyun", "冰雪清韵"],
	["snow_hedao", "冰雪鹤道"],
	["snow_hepin", "冰雪鹤拼"],
	["snow_jiandao", "冰雪键道"],
	["snow_sanpin", "冰雪三拼"],
	["snow_liandao", "冰雪莲道"],
	["snow_huandao", "冰雪鹮道"],
].map(([schema, name]) => ({ schema, name }));

export function scopeForFiles(
	files: string[],
	present: (path: string) => boolean = () => true,
) {
	const selected = new Set<string>();
	for (const path of files) {
		if (/^(?:AGENTS\.md|GEMINI\.md|README[^/]*\.md|docs\/.*\.md)$/.test(path))
			continue;
		const match = /^spec\/(snow_[a-z]+)\.test\.yaml$/.exec(path);
		if (
			!match ||
			!schemes.some((s) => s.schema === match[1]) ||
			!present(path)
		) {
			return { testsOnly: false, schemes };
		}
		selected.add(match[1]);
	}
	return {
		testsOnly: true,
		schemes: schemes.filter((s) => selected.has(s.schema)),
	};
}

if (import.meta.main) {
	let scope = { testsOnly: false, schemes };
	const { EVENT_NAME, BASE_SHA, HEAD_SHA, TARGET_SCHEMA, TARGET_DEPLOY } =
		process.env;
	if (EVENT_NAME === "workflow_dispatch") {
		if (TARGET_SCHEMA && !schemes.some((s) => s.schema === TARGET_SCHEMA))
			throw new Error("Unknown schema");
		if (TARGET_SCHEMA || TARGET_DEPLOY)
			scope = {
				testsOnly: true,
				schemes: schemes.filter(
					(s) => !TARGET_SCHEMA || s.schema === TARGET_SCHEMA,
				),
			};
	} else if (
		BASE_SHA &&
		!/^0+$/.test(BASE_SHA) &&
		HEAD_SHA &&
		// 改写单提交分支后，旧提交可能已不在 checkout 的可达历史中；保守跑全量。
		spawnSync("git", ["cat-file", "-e", `${BASE_SHA}^{commit}`], {
			stdio: "ignore",
			windowsHide: true,
		}).status === 0
	) {
		// PR compares against the merge base; push compares the complete pushed range.
		const range = `${BASE_SHA}${EVENT_NAME === "pull_request" ? "..." : ".."}${HEAD_SHA}`;
		const files = execFileSync(
			"git",
			["diff", "--name-only", "--no-renames", "-z", range],
			{ encoding: "utf8" },
		)
			.split("\0")
			.filter(Boolean);
		scope = scopeForFiles(files, existsSync);
	}
	const output = `schemes=${JSON.stringify(scope.schemes)}\ntests-only=${scope.testsOnly}\nfunctional=${scope.schemes.length > 0}\nlatency=${!scope.testsOnly}\n`;
	if (process.env.GITHUB_OUTPUT)
		appendFileSync(process.env.GITHUB_OUTPUT, output);
	console.log(output);
}
