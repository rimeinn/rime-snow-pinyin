export interface AuditObservation {
	candidates: string[];
	commit: string;
	completed: boolean;
	pages?: { page: number; candidates: string[]; last?: boolean }[];
}
export interface AuditFinding {
	endpointMatch: boolean | null;
	actualRank: number | null;
	missedAnyFirst: boolean;
	missedShorterFirst: boolean;
	commitAudit?: {
		predictedCommitValid: boolean | null;
		bestCommitValid: boolean | null;
	};
}
/** A known non-first candidate is not a broken first-choice submission. */
export function auditHasFailure(x: AuditFinding): boolean {
	return (
		x.endpointMatch !== true ||
		x.missedAnyFirst ||
		x.missedShorterFirst ||
		(x.actualRank === 1 && x.commitAudit?.predictedCommitValid === false) ||
		x.commitAudit?.bestCommitValid === false
	);
}
/** Fixed confirmation key is retained; Shift is one press per consecutive run. */
export function auditPhysicalKeys(code: string) {
	return (
		code.length +
		[...code].filter(
			(c, i) => /[A-Z]/.test(c) && (i === 0 || !/[A-Z]/.test(code[i - 1])),
		).length +
		1
	);
}
export function auditFirst(o: AuditObservation | undefined, text: string) {
	return Boolean(
		o?.completed && (o.commit ? o.commit === text : o.candidates[0] === text),
	);
}
export function auditEndpoint(
	o: AuditObservation,
	text: string,
	expected: number,
) {
	if (!o.completed) return { rank: 0, match: false };
	if (o.commit) {
		const rank = Number(o.commit === text);
		return { rank, match: rank === expected };
	}
	for (const p of o.pages || []) {
		const i = p.candidates.indexOf(text);
		if (i >= 0) {
			const rank = p.page * 6 + i + 1;
			return { rank, match: rank === expected };
		}
	}
	const i = o.candidates.indexOf(text);
	if (i >= 0) return { rank: i + 1, match: i + 1 === expected };
	if (o.pages?.at(-1)?.last) return { rank: 0, match: false };
	const verified = o.pages?.length ? (o.pages.at(-1)!.page + 1) * 6 : 6;
	return { rank: null, match: expected <= verified ? false : null };
}
