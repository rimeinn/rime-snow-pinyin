import assert from "node:assert/strict";
import { resolve } from "node:path";

/** 所有子翻译器都必须检查，不能只列出已知的四个主命名空间。 */
export function assertUserDictionariesDisabled(
	value: unknown,
	path = "schema",
) {
	if (!value || typeof value !== "object") return;
	for (const [key, child] of Object.entries(value)) {
		const field = `${path}/${key}`;
		if (key === "enable_user_dict" || key === "enable_schema_user_dict")
			assert.equal(child, false, `实验用户词典未禁用：${field}`);
		else assertUserDictionariesDisabled(child, field);
	}
}

export function assertPrivateObservation(sample: any, directory: string) {
	assert.equal(
		sample.isolationContract,
		"private-shared-and-user-all-userdict-disabled-v1",
		"旧观测未证明共享目录／用户词典隔离，必须重采",
	);
	for (const field of ["userDataDir", "sharedDataDir"])
		assert(
			typeof sample[field] === "string" &&
				resolve(sample[field]) === resolve(directory),
			`实际 ${field} 不是本批私有目录`,
		);
	assert.equal(sample.requestEncoding, "paired-confirmation-v1");
}
