// 只生成探针；真实候选审计由 GitHub Actions 的 Mira 执行。
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { rootPath } from "./lib/paths";

const [schema, destination] = process.argv.slice(2);
const audit = JSON.parse(
	readFileSync(rootPath("config/shengbi-shortcuts.json"), "utf8"),
).schemas[schema] as
	| {
			words: Record<string, string>;
			coveredWithinThreeKeys: Record<string, string>;
			initialPairs?: Record<string, string>;
			multiwordInitialCodes?: Record<string, string[]>;
	  }
	| undefined;
if (!audit || !destination)
	throw new Error(
		"用法：bun scripts/generate-shengbi-candidate-audit.ts <21×21 schema_id> <输出文件>",
	);
const words = Object.values(audit.words);
const owners = { ...audit.initialPairs, ...audit.words };
const ownerByWord = Object.fromEntries(
	Object.entries(owners).map(([code, word]) => [word, code]),
);
// 枚举物理路径而非静态模型的冠军：同一词可在多个码位首选，模型以词为键
// 会合并这些入口；非空音节桶也要核对，不能只验证预测的声声空桶。
const initials = "bpmfdtnlgkhjqxzcsrywe";
const codes = [...initials].flatMap((first) => [
	first,
	...[...initials].flatMap((second) =>
		["", ..."aviuo"].map((aux) => first + second + aux),
	),
]);
codes.push(...new Set(Object.values(audit.multiwordInitialCodes ?? {}).flat()));
const spec = {
	schema,
	source_dir: rootPath(),
	script:
		audit.initialPairs !== undefined
			? `short_word_owners = {\n${Object.entries(ownerByWord)
					.map(
						([word, code]) =>
							`  [${JSON.stringify(word)}] = ${JSON.stringify(code)},`,
					)
					.join("\n")}\n}`
			: `short_words = {\n${words.map((word) => `  [${JSON.stringify(word)}] = true,`).join("\n")}\n}`,
	deploy: {
		three_key_collision: {
			patch: {
				"translator/enable_user_dict": false,
				"translator/enable_schema_user_dict": false,
			},
			tests: codes.map((code) => ({
				send: code,
				assert:
					audit.initialPairs !== undefined
						? `(cand[1] == nil or short_word_owners[cand[1].text] == nil or short_word_owners[cand[1].text] == ${JSON.stringify(code)}) or error("short-word collision: " .. tostring(cand[1] and cand[1].text))`
						: '(cand[1] == nil or not short_words[cand[1].text]) or error("short-word collision: " .. tostring(cand[1] and cand[1].text))',
			})),
		},
		...(audit.initialPairs !== undefined && {
			shortcut_ownership: {
				patch: {
					"translator/enable_user_dict": false,
					"translator/enable_schema_user_dict": false,
				},
				tests: Object.entries(owners).map(([code, word]) => ({
					send: code,
					assert: `cand[1] ~= nil and cand[1].text == ${JSON.stringify(word)}`,
				})),
			},
		}),
	},
};
const path = resolve(destination);
mkdirSync(dirname(path), { recursive: true });
// JSON 是 YAML 的子集，避免候选矩阵为生成探针安装整套脚本依赖。
writeFileSync(path, `${JSON.stringify(spec, null, 2)}\n`, "utf8");
console.log(`${schema}：生成 ${codes.length} 个三键内入口的跨路径碰撞探针。`);
