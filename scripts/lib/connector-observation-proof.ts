import assert from "node:assert/strict";

/** 长批次复用曾实测漂移；抽样通过不能授权复用未抽到的请求。 */
export function assertConnectorObservationProof(manifest: any): void {
	assert.equal(
		manifest.collectionContract,
		"per-key-menu-v1",
		"禁止混入未读取逐键菜单的旧采集",
	);
	assert.equal(
		manifest.sessionPolicy,
		"isolated-per-request",
		"禁止使用长批次复用会话数据：已有实际候选／上屏漂移证据",
	);
	assert.equal(
		manifest.sessionAudit?.isolatedOrderInvariant,
		true,
		"缺少逐请求独立会话的正反序核验",
	);
}
