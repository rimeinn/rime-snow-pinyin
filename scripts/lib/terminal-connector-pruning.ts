/** 终端连接路径的保守剪枝；known 中的路径必须已经通过真实提交验证。 */
export function terminalConnectorDominated(
	known: readonly {
		selectionCount: number;
		displayCode: string;
		keyCost: number;
		instant: boolean;
	}[],
	input: string,
	selections: number,
	lower: number,
	hasTargetTail: boolean,
	preserveSelectionPriority: boolean,
): boolean {
	if (hasTargetTail) return false;
	return known.some(
		(p) =>
			(preserveSelectionPriority && p.selectionCount < selections) ||
			(p.selectionCount === selections &&
				p.displayCode.replace(/^[⇧?]/u, "")[0] === input[0] &&
				p.keyCost + Number(!p.instant) < lower),
	);
}
