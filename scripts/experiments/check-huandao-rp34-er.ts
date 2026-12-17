/** 本机原生 DLL 诊断，不替代 GitHub Actions 的 Mira 双运行时门禁。 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { RimeCandidateOracle } from "../lib/rime-candidate-oracle";
import { rootPath } from "../lib/paths";
import { CString, ptr, read } from "bun:ffi";
import { spawnSync } from "node:child_process";
import { load } from "js-yaml";

const schema = "snow_huandao";
const mapping = JSON.parse(
	readFileSync(rootPath("config/snow-huandao-mapping.json"), "utf8"),
);
assert.equal(mapping.id, "T2126-QAZ7-M15-RP34-ER");
const output = rootPath("output/huandao-rp34-er-diagnostic");
mkdirSync(output, { recursive: true });
const oracle = new RimeCandidateOracle([schema], {
	sourceDirectory: rootPath(),
	cacheRoot: resolve(output, "cache"),
	compiledCacheRoot: resolve(output, "compiled"),
});
type Finding = {
	kind: string;
	code: string;
	expected: string;
	actual: string[];
	commit: string;
	completed: boolean;
};
const failures: Finding[] = [];
const counts: Record<string, number> = {};
// 仅诊断：读取同一个隔离会话的注释和预编辑，生产查询 API 保持不变。
const native = oracle as unknown as {
	session: bigint;
	library: { symbols: Record<string, (...args: any[]) => any> };
	takeCommit(): string;
};
const state = () => {
	const context = new Uint8Array(88);
	new DataView(context.buffer).setInt32(0, 84, true);
	if (!native.library.symbols.RimeGetContext(native.session, context))
		return {
			preedit: "",
			candidates: [] as { text: string; comment: string }[],
		};
	try {
		const p = ptr(context),
			list = read.ptr(p, 56),
			count = read.i32(p, 48),
			preedit = read.ptr(p, 24);
		return {
			preedit: preedit ? String(new CString(preedit)) : "",
			candidates: Array.from({ length: count }, (_, i) => ({
				text: String(new CString(read.ptr(list, i * 24))),
				comment: read.ptr(list, i * 24 + 8)
					? String(new CString(read.ptr(list, i * 24 + 8)))
					: "",
			})),
		};
	} finally {
		native.library.symbols.RimeFreeContext(context);
	}
};
const interact = (sequence: string) => {
	oracle.observeUncached("");
	let commit = "";
	for (const token of sequence.match(/\{[^{}]+\}|[^{}]/gu) ?? []) {
		const names: Record<string, [number, number]> = {
			"{BackSpace}": [0xff08, 0],
			"{Escape}": [0xff1b, 0],
			"{Page_Down}": [0xff56, 0],
			"{Page_Up}": [0xff55, 0],
			"{less}": [60, 0],
			"{greater}": [62, 0],
			"<": [44, 1],
			">": [46, 1],
		};
		const [key, modifier] = names[token] ?? [
			token.codePointAt(0)!,
			/[A-Z]/u.test(token) ? 1 : 0,
		];
		native.library.symbols.RimeProcessKey(native.session, key, modifier);
		state();
		commit += native.takeCommit();
	}
	return { ...state(), commit };
};
const actions: {
	keys: string;
	top?: string;
	has?: string;
	commit?: string;
	preedit?: string;
	comment?: string;
}[] = [
	{ keys: "xox", top: "学校" },
	{ keys: "xoxseo", has: "学校" },
	{ keys: "bkmoY", top: "并没有" },
	{ keys: "bkmoaY", top: "并没有" },
	{ keys: "bkmoaoY", top: "并没有" },
	{ keys: "bkmoYao{BackSpace}", top: "并没有", preedit: "bkmoY 续 A" },
	{ keys: "bkmoYao{BackSpace}b", commit: "并没有", preedit: "b" },
	{ keys: "becuY", top: "版权所有" },
	{ keys: "becuaY", top: "版权所有" },
	{ keys: "becuauY", top: "版权所有" },
	{ keys: "moyvG", top: "每一个" },
	{ keys: "sfyveG", top: "是一个" },
	{ keys: "bp]", top: "摆上", comment: "__上" },
	{ keys: "bS", top: "不时", comment: "__时" },
	{ keys: "b]b", commit: "不是", preedit: "b" },
	{ keys: "b]{BackSpace}", top: "不", preedit: "b" },
	{ keys: "b]{Escape}", commit: "", preedit: "" },
	{ keys: "b[", commit: "不不" },
	{ keys: "pxfkGd", commit: "科学发展观", preedit: "d" },
	{ keys: "rgkn<", commit: "人工智能" },
	{ keys: "rekn<", commit: "人工智能" },
	{ keys: "srfqe>", commit: "输入法" },
	{ keys: "gfyx>", commit: "股份有限公司" },
	{ keys: "bnxo;", commit: "冰雪的" },
	{ keys: "bnxo/", commit: "冰雪了" },
	{ keys: "jruaa", top: "几" },
	{ keys: "vlo", has: "㬚" },
];
const verify = (kind: string, code: string, expected: string, first = true) => {
	const result = oracle.observeUncached(code);
	counts[kind] = (counts[kind] ?? 0) + 1;
	if (
		!result.completed ||
		result.commit ||
		(first
			? result.candidates[0] !== expected
			: !result.candidates.includes(expected))
	)
		failures.push({
			kind,
			code,
			expected,
			actual: result.candidates.slice(0, 12),
			commit: result.commit,
			completed: result.completed,
		});
};
try {
	oracle.selectSchema(schema);
	for (const line of process.argv.includes("--interactions-only")
		? []
		: readFileSync(rootPath(`${schema}.fixed.txt`), "utf8").split(/\r?\n/u)) {
		if (line.startsWith("#") || !line.includes("\t")) continue;
		const [code, text] = line.split("\t");
		if (text.startsWith("∅ ")) {
			const result = oracle.observeUncached(code);
			const [, upper, lower] = text.split(" ");
			counts.lettersNatural = (counts.lettersNatural ?? 0) + 1;
			if (
				!result.completed ||
				result.commit ||
				!/^\p{Script=Han}$/u.test(result.candidates[0] ?? "") ||
				result.candidates[1] !== upper ||
				result.candidates[2] !== lower
			)
				failures.push({
					kind: "lettersNatural",
					code,
					expected: text,
					actual: result.candidates.slice(0, 6),
					commit: result.commit,
					completed: result.completed,
				});
		} else verify("fixed", code, text.split(" ")[0]);
	}
	for (const line of process.argv.includes("--interactions-only")
		? []
		: readFileSync(rootPath(`lua/snow/shortcut_owners/${schema}.txt`), "utf8")
				.trim()
				.split(/\r?\n/u)) {
		const [code, text] = line.split("\t");
		verify("owner", code, text);
	}
	for (const [code, text] of [
		["bnxoeo", "冰雪"],
		["srfqeu", "输入法"],
		["rgknae", "人工智能"],
		["sufeoa", "输入法"],
		["reknia", "人工智能"],
		["xoxseo", "学校"],
		["bgeuue", "不管"],
		["pxfkG", "科学发展观"],
		["khrmGHG", "中华人民共和国"],
	])
		verify("routes", code, text, false);
	for (const { letter, code } of JSON.parse(
		readFileSync(rootPath("config/snow-huandao-letter-buckets.json"), "utf8"),
	).letters) {
		const actual = oracle.observeUncached(code);
		counts.letters = (counts.letters ?? 0) + 1;
		if (
			actual.commit ||
			!actual.completed ||
			actual.candidates[1] !== letter.toUpperCase() ||
			actual.candidates[2] !== letter.toLowerCase()
		)
			failures.push({
				kind: "letters",
				code,
				expected: letter,
				actual: actual.candidates.slice(0, 6),
				commit: actual.commit,
				completed: actual.completed,
			});
	}
	for (const { digit, tonedShapeCode: code } of JSON.parse(
		readFileSync(rootPath("config/shenyun-21x26-number-codes.json"), "utf8"),
	).numbers)
		verify("numbers", code, digit, false);
	const actionResults = actions.map((test) => {
		const actual = interact(test.keys);
		const passed =
			(test.top === undefined || actual.candidates[0]?.text === test.top) &&
			(test.has === undefined ||
				actual.candidates.some((c) => c.text === test.has)) &&
			(test.commit === undefined
				? actual.commit === ""
				: actual.commit === test.commit) &&
			(test.preedit === undefined || actual.preedit === test.preedit) &&
			(test.comment === undefined ||
				actual.candidates[0]?.comment.startsWith(test.comment));
		if (!passed)
			failures.push({
				kind: "interaction",
				code: test.keys,
				expected: JSON.stringify(test),
				actual: actual.candidates
					.slice(0, 6)
					.map((c) => c.text + "/" + c.comment),
				commit: actual.commit,
				completed: true,
			});
		return { test, actual, passed };
	});
	counts.interactions = actions.length;
	let coldSpec:
		| { checked: number; skipped: string[]; output: string }
		| undefined;
	if (process.argv.includes("--cold-spec")) {
		const spec = load(
			readFileSync(rootPath("spec/snow_huandao.test.yaml"), "utf8"),
		) as any;
		const skipped: string[] = [];
		const luaQuote = (value: string) =>
			JSON.stringify(value).replace(/\\u([0-9a-f]{4})/giu, "\\u{$1}");
		const chunks: string[] = [];
		let checked = 0;
		for (const [deployName, deploy] of Object.entries(spec.deploy) as [
			string,
			any,
		][]) {
			if (deploy.patch || /learning|learned/u.test(deployName)) {
				skipped.push(deployName);
				continue;
			}
			oracle.setOptions(deploy.options ?? { traditionalization: false });
			chunks.push("do", spec.script, "append_orders=nil; six_code_top=nil");
			for (const test of deploy.tests) {
				const actual = interact(test.send);
				checked++;
				chunks.push(
					`cand={${actual.candidates.map((c) => `{text=${luaQuote(c.text)},comment=${luaQuote(c.comment)}}`).join(",")}};preedit=${luaQuote(actual.preedit)};commit=${actual.commit ? luaQuote(actual.commit) : "nil"}`,
				);
				chunks.push(
					`do local ok,value=pcall(function() return (${test.assert}) end); if not ok or not value then io.stderr:write(${luaQuote(deployName + "/" + test.send + ": ")}..tostring(value).."\\n"); failures=failures+1 end end`,
				);
			}
			chunks.push("end");
		}
		const file = resolve(output, "cold-spec.lua");
		writeFileSync(
			file,
			"local failures=0\nutf8=utf8 or {len=function(s) local _,n=s:gsub('[^\\128-\\193]','');return n end}\n" +
				chunks.join("\n") +
				"\nif failures>0 then os.exit(1) end\n",
		);
		const run = spawnSync(process.env.LUA54 ?? "lua", [file], {
			encoding: "utf8",
		});
		coldSpec = { checked, skipped, output: run.stdout + (run.stderr ?? "") };
		writeFileSync(
			resolve(output, "cold-spec-result.json"),
			JSON.stringify({ status: run.status, ...coldSpec }, null, 2) + "\n",
		);
		if (run.status !== 0)
			failures.push({
				kind: "cold-spec",
				code: "native-defaults",
				expected: "Lua assertions",
				actual: [coldSpec.output],
				commit: "",
				completed: true,
			});
		counts.coldSpec = checked;
	}
	const report = {
		schema,
		layoutId: mapping.id,
		dll: oracle.runtimeDll,
		dllSha256: createHash("sha256")
			.update(readFileSync(oracle.runtimeDll))
			.digest("hex"),
		counts,
		coldSpec,
		failures,
		actionResults,
		formalCi: "pending; no push requested",
	};
	const reportFile = resolve(
		output,
		process.argv.includes("--interactions-only")
			? "interactions.json"
			: "report.json",
	);
	writeFileSync(reportFile, JSON.stringify(report, null, 2) + "\n");
	console.log(
		JSON.stringify({ counts, failures: failures.length, report: reportFile }),
	);
	if (failures.length) process.exitCode = 1;
} finally {
	oracle.close();
}
