/** 固定筛选得到的逐词确认分词，生成真实后继边界与整段回放请求。 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const directory = resolve(
	process.argv[2] ?? "output/connector-review-complete",
);
const runtime = process.argv[3] ?? "1.17.0";
const schemas = (process.argv[4] ?? "snow_lanpin,snow_sanpin").split(",");
const reportMap = process.argv[6]
	? JSON.parse(readFileSync(resolve(process.argv[6]), "utf8"))
	: {};
const model = JSON.parse(readFileSync(join(directory, "model.json"), "utf8"));
const requests: any = { schemas: {} };
const plans: any = {
	contract: "fixed-explicit-segmentation-boundary-audit-v1",
	runtime,
	corpusSha256: model.corpusSha256,
	sourceFingerprint: model.sources,
	limits: [
		"先固定显式确认口径得到的分词，再逐个实测后继边界；不宣称所有连续路径的全局最短",
		"前后使用同一批完整可覆盖片段；全部语料参与筛选，不是未见语料成绩",
	],
	schemas: {},
};
for (const schema of schemas) {
	const report = JSON.parse(
		readFileSync(
			reportMap[schema]
				? resolve(reportMap[schema])
				: join(directory, `analysis-${runtime}`, `${schema}.json`),
			"utf8",
		),
	);
	assert.deepEqual(report.sourceFingerprint, model.sources);
	assert.equal(
		report.sessionPolicy,
		"isolated-per-request",
		"旧复用会话评分已撤回",
	);
	assert(report.ordinaryRoutes?.length);
	const codes = new Set<string>(),
		ex = new Set(report.excluded),
		cases: any[] = [];
	const lookup = (connections: any[]) => {
		const paths = new Map<string, any>();
		for (const row of [...report.ordinaryRoutes, ...connections]) {
			const old = paths.get(row.word);
			if (!old || row.cost < old.cost) paths.set(row.word, row);
		}
		return paths;
	};
	const before = lookup(report.currentConnectionRoutes),
		after = lookup(report.planned);
	const segment = (text: string, paths: Map<string, any>) => {
		const chars = [...text],
			best = new Float64Array(chars.length + 1).fill(Infinity),
			prev = new Map<number, any>();
		best[0] = 0;
		for (let end = 1; end <= chars.length; end++)
			for (let n = 1; n <= 5 && n <= end; n++) {
				const word = chars.slice(end - n, end).join(""),
					path = paths.get(word);
				if (!path) continue;
				const cost = best[end - n] + path.cost;
				if (cost < best[end]) {
					best[end] = cost;
					prev.set(end, { ...path, start: end - n, end });
				}
			}
		assert(
			Number.isFinite(best[chars.length]),
			`缺完整路径：${schema}/${text}`,
		);
		const tokens: any[] = [];
		for (let pos = chars.length; pos > 0; ) {
			const row = prev.get(pos);
			assert(row);
			tokens.unshift(row);
			pos = row.start;
		}
		return { cost: best[chars.length], tokens };
	};
	for (const domain of model.domains)
		for (let i = 0; i < domain.segments.length; i++) {
			const id = `${domain.id}/${i}`,
				text = domain.segments[i];
			if (ex.has(id)) continue;
			const pair: any = { id, text };
			for (const [label, paths] of [
				["before", before],
				["after", after],
			] as const) {
				const row = segment(text, paths);
				pair[label] = row;
				for (let n = 0; n < row.tokens.length; n++) {
					const token = row.tokens[n],
						raw = token.input.endsWith(" ")
							? token.input.slice(0, -1)
							: token.input;
					token.raw = raw;
					token.instant = !token.input.endsWith(" ");
					codes.add(raw);
					codes.add(raw + " ");
					if (n + 1 < row.tokens.length) {
						const next = row.tokens[n + 1].input[0];
						assert(/^[a-z;/]$/u.test(next));
						token.next = next;
						codes.add(next);
						codes.add(raw + next);
					}
				}
			}
			cases.push(pair);
		}
	requests.schemas[schema] = {
		codes: [...codes].sort((a, b) => a.length - b.length || a.localeCompare(b)),
	};
	plans.schemas[schema] = { proposal: report.proposal, cases };
	console.log(
		`${schema}: ${cases.length} 同覆盖片段，${codes.size} 后继／确认请求`,
	);
}
const out = process.argv[5]
	? resolve(process.argv[5])
	: join(directory, "flow");
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "requests.json"), JSON.stringify(requests) + "\n");
writeFileSync(join(out, "plan.json"), JSON.stringify(plans) + "\n");
