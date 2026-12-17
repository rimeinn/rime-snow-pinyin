export interface RimeCandidateQueryDriver {
	clearComposition(): void;
	processKey(keycode: number, modifier: number): void;
	readCandidates(): string[];
	takeCommit(): string;
}

/** 仅续按当前真实会话刚生成的字母码预览；其他会话操作必须使它失效。 */
export class RimeCandidatePreview {
	private code: string | undefined;
	hits = 0;
	invalidate(): void {
		this.code = undefined;
	}
	query(
		code: string,
		driver: RimeCandidateQueryDriver,
		observePrefix?: Parameters<typeof queryRimeCandidates>[2],
		reuse = true,
	): ReturnType<typeof queryRimeCandidates> {
		const previous = this.code;
		this.invalidate();
		let result: ReturnType<typeof queryRimeCandidates>;
		if (reuse && previous !== undefined && code === previous + " ") {
			if (driver.takeCommit() !== "")
				throw new Error(`确认前有未消费的上屏文本：${code}`);
			driver.processKey(32, 0);
			const candidates = driver.readCandidates(),
				commit = driver.takeCommit();
			result = {
				candidates: commit ? [] : candidates,
				commit,
				completed: true,
			};
			observePrefix?.(code, { ...result, candidates: [...result.candidates] });
			this.hits++;
		} else result = queryRimeCandidates(code, driver, observePrefix);
		if (
			/^[a-zA-Z]+$/u.test(code) &&
			result.completed &&
			!result.commit &&
			result.candidates.length
		)
			this.code = code;
		return result;
	}
}

/** 每键读取完整候选页，并拒绝中途上屏后只剩尾段的伪候选。 */
export function queryRimeCandidates(
	code: string,
	driver: RimeCandidateQueryDriver,
	observePrefix?: (
		code: string,
		result: { candidates: string[]; commit: string; completed: boolean },
	) => void,
): { candidates: string[]; commit: string; completed: boolean } {
	driver.clearComposition();
	if (driver.takeCommit() !== "")
		throw new Error(`查询前有未消费的上屏文本：${code}`);
	let result: string[] = [];
	for (const [index, character] of [...code].entries()) {
		driver.processKey(
			character === "<"
				? 44
				: character === ">"
					? 46
					: (character.codePointAt(0) ?? 0),
			/[A-Z<>]/u.test(character) ? 1 : 0,
		);
		result = driver.readCandidates();
		const commit = driver.takeCommit();
		observePrefix?.(code.slice(0, index + 1), {
			candidates: commit ? [] : [...result],
			commit,
			completed: true,
		});
		if (commit !== "")
			return { candidates: [], commit, completed: index === code.length - 1 };
	}
	return { candidates: result, commit: "", completed: true };
}
