export function probeRequestCodes(
	codes: readonly string[],
	exact: boolean,
): string[] {
	return [
		...new Set(
			codes.flatMap((code) =>
				exact
					? [code]
					: Array.from({ length: code.length }, (_, index) =>
							code.slice(0, index + 1),
						),
			),
		),
	];
}
