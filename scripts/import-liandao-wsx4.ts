import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { rootPath } from "./lib/paths";

// 仅显式导入本机 benchmark；日常生成和 CI 使用仓库内冻结数据。
const directory = process.argv[2];
if (!directory)
	throw new Error("用法：bun scripts/import-liandao-wsx4.ts <benchmark 目录>");
const id = "T2121-WSX4-G8-M15-NV-QR";
const sha256 = (value: string | Buffer) =>
	createHash("sha256").update(value).digest("hex");
const files = [
	"a7_CKT_R11.html",
	"research/config/toned-2121-wsx4-nv-qr.json",
	"research/.cache/wsx4-nv-qr-r11/fixture.json",
	"research/notes/2026-12-08-wsx4-nv-qr-r11-publication.json",
];
const contents = files.map((file) => readFileSync(resolve(directory, file)));
const html = contents[0].toString("utf8");
const start = html.indexOf('<script id="payload"');
assert.ok(start >= 0, "缺少 R11 payload");
const from = html.indexOf(">", start) + 1;
const payload = JSON.parse(
	gunzipSync(
		Buffer.from(html.slice(from, html.indexOf("</script>", from)), "base64"),
	).toString(),
);
const config = JSON.parse(contents[1].toString());
const fixture = JSON.parse(contents[2].toString());
const publication = JSON.parse(contents[3].toString());
const native = payload.tonedContractBenchmark.schemes.research[id];
assert.equal(config.id, id);
assert.equal(native.id, id);
assert.equal(publication.id, id);
assert.equal(sha256(contents[1]), publication.configSha256);
assert.deepEqual(fixture.tonedCodes, native.tonedCodes);
assert.deepEqual(fixture.pinyin, payload.pinyin);
assert.deepEqual(native.contract.wordAuxiliaryPolicy, {
	word2: "21",
	word3: "231",
	word4: "14",
});
const previous = JSON.parse(
	readFileSync(rootPath("config/snow-jiandao-toned-mapping.json"), "utf8"),
);
assert.equal(
	previous.id,
	"CR-REF-7e650f7a4c",
	"仅从替换前生产布局导入一次，勿覆盖旧布局审计",
);
const bucketSummary = (codes: string[]) => {
	const buckets = new Map<string, number>();
	for (const code of codes) buckets.set(code, (buckets.get(code) ?? 0) + 1);
	const collisions = [...buckets.values()].filter((count) => count > 1);
	return {
		occupiedBuckets: buckets.size,
		vacantBuckets: 441 - buckets.size,
		collisionBuckets: collisions.length,
		affectedSyllables: collisions.reduce((a, b) => a + b, 0),
	};
};
const output = {
	id,
	name: config.name,
	sourceRepository: "more-14-different/shuangpin-layout-benchmark",
	sourceCommit: publication.browser
		? "73616aad9c436a0ac0aa15af5588d040f136d6e8"
		: config.sourceRevision,
	sourceFiles: Object.fromEntries(
		files.map((file, i) => [file, sha256(contents[i])]),
	),
	config,
	pinyin: fixture.pinyin,
	tonedCodes: native.tonedCodes,
	firstByKey: native.keyboards.firstByKey,
	rhymeAtoms: fixture.rhymeAtoms.map(({ name, roots, finals }: any) => ({
		name,
		roots,
		finals,
	})),
	previousLayoutAudit: {
		id: previous.id,
		...bucketSummary(Object.values(previous.referenceTonedCodes)),
		runtimeVacantCodes: previous.runtimeVacantCodes,
	},
	researchSummary: bucketSummary(
		native.tonedCodes
			.flat()
			.filter(Boolean)
			.map((code: string) => code.toLowerCase()),
	),
};
assert.equal(output.researchSummary.occupiedBuckets, 426);
writeFileSync(
	rootPath("docs/liandao-wsx4-source.json"),
	`${JSON.stringify(output, null, 2)}\n`,
);
console.log(
	`${id}：冻结 ${fixture.pinyin.length} 组音节、${native.inventory.legalTonedSyllables} 个带调读音及来源摘要。`,
);
