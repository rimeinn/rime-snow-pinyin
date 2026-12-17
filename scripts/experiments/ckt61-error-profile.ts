/** Resolve the frozen profile after cold storage without changing the model. */
import { existsSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
export function ckt61ErrorProfile(benchmark: string) {
	const candidates = [
		process.env.CKT61_ERROR_PROFILE,
		join(
			benchmark,
			"research/.cache/ckt-long-code-audit-20261118/error-profile-all-roles.json",
		),
		resolve(
			"output/ckt61-prediction-audit/rebuilt-errors/error-profile-all-roles.json",
		),
	].filter(Boolean) as string[];
	const file = candidates.find((p) => existsSync(p));
	if (!file)
		throw Error(
			"Frozen error profile unavailable; restore a verified independent copy or set CKT61_ERROR_PROFILE.",
		);
	const expected =
		"4a1b9a67327915c2dd74ec6251867d80c7ac410a71c3e247d0f30c7e1fcbd70c";
	if (
		createHash("sha256").update(readFileSync(file)).digest("hex") !== expected
	)
		throw Error(`Frozen error profile hash mismatch: ${file}`);
	return resolve(file);
}
