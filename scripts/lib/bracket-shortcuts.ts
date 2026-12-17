import { existsSync, readFileSync } from "node:fs";
import { rootPath } from "./paths";

const cache = new Map<string, Set<string>>();

/**
 * 读取指定 21×21 方案的静态单字 `[` 连接表，找出在 1 码或 2 码后按 `[` 即可成为
 * 首选（实耗 ≤ 3 键且可顶屏）的「×上」词。这类词与 `[` 键功能重复，不应占用 SBB/SS/SSB。
 * 若同音节被「×是」截胡导致无法经 1～2 码 `[` 直出（如「身上」「路上」），则不排除。
 */
export function bracketCoveredUpperWords(schema: string): ReadonlySet<string> {
	const cached = cache.get(schema);
	if (cached) return cached;
	const routePath = rootPath(`lua/snow/brackets/${schema}.txt`);
	const wordsPath = rootPath("lua/snow/brackets/words.txt");
	const result = new Set<string>();
	if (!existsSync(routePath) || !existsSync(wordsPath)) {
		cache.set(schema, result);
		return result;
	}
	const bracketWords = new Map<
		string,
		Array<{ word: string; weight: number }>
	>();
	for (const line of readFileSync(wordsPath, "utf8").split(/\r?\n/u)) {
		if (!line || line.startsWith("#")) continue;
		const [first, word, last, rawWeight] = line.split("\t");
		if (!first || !word || !last) continue;
		const key = `${first} ${last}`;
		const list = bracketWords.get(key) ?? [];
		list.push({ word, weight: Number(rawWeight) || 0 });
		bracketWords.set(key, list);
	}
	const routeEntries: Array<{ code: string; reading: string; chars: string }> =
		[];
	const prefixes = new Set<string>();
	for (const line of readFileSync(routePath, "utf8").split(/\r?\n/u)) {
		if (!line || line.startsWith("#")) continue;
		const [code, reading, chars] = line.split("\t");
		if (!code || !reading || !chars) continue;
		routeEntries.push({ code, reading, chars });
		if (code.length >= 1) prefixes.add(code[0]);
		if (code.length >= 2) prefixes.add(code.slice(0, 2));
	}
	for (const input of prefixes) {
		const routes = new Map<string, Set<string>>();
		for (const entry of routeEntries) {
			if (!entry.code.startsWith(input)) continue;
			const set = routes.get(entry.reading) ?? new Set<string>();
			for (const ch of entry.chars) set.add(ch);
			routes.set(entry.reading, set);
		}
		for (const tail of ["shi4", "shang4"] as const) {
			const found = new Map<string, number>();
			for (const [reading, chars] of routes) {
				for (const item of bracketWords.get(`${reading} ${tail}`) ?? []) {
					if (chars.has([...item.word][0])) {
						found.set(
							item.word,
							Math.max(found.get(item.word) ?? 0, item.weight),
						);
					}
				}
			}
			if (found.size > 0) {
				const top = [...found].sort(
					(a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1),
				)[0][0];
				if (tail === "shang4") result.add(top);
				break;
			}
		}
	}
	cache.set(schema, result);
	return result;
}
