import assert from "node:assert/strict";
import test from "node:test";
import {
	reusableSingleObservation,
	singleObservationBudget,
} from "../../lib/single-observation-cache";

test("仅共享编码合并页预算，原策略保持原始请求", () => {
	assert.equal(singleObservationBudget(0, 2, true), 1);
	assert.equal(singleObservationBudget(2, 4, true), 3);
	assert.equal(singleObservationBudget(2, 4, false), 2);
	assert.equal(singleObservationBudget(2, 4, true, true), 2);
	assert.equal(singleObservationBudget(14, 2, true), 14);
});

const page = (last = false, candidates = ["甲"]) => ({
	page: 0,
	pageSize: 6,
	last,
	candidates,
	selectKeys: "123456",
});
const record = (
	pages: (ReturnType<typeof page> & { selections?: { text: string }[] })[] = [
		page(),
	],
	completed = true,
	commit = "",
	budget = 0,
) => ({ budget, result: { completed, commit, candidates: ["甲"], pages } });

test("扩大预算仅在已证实末页、空页或查询终止时复用", () => {
	assert.equal(reusableSingleObservation(record(), 5), false);
	assert.equal(reusableSingleObservation(record([page(true)]), 5), true);
	assert.equal(reusableSingleObservation(record([page(false, [])]), 5), true);
	assert.equal(reusableSingleObservation(record([], false), 5), true);
	assert.equal(reusableSingleObservation(record([], true, "甲"), 5), true);
	assert.equal(reusableSingleObservation(record([], true), 5), false);
});

test("已观察到目标的最早页不会被后页改善，声笔必须以实际选择输出为准", () => {
	assert.equal(reusableSingleObservation(record(), 5, false, "甲"), true);
	assert.equal(reusableSingleObservation(record(), 5, false, "乙"), false);
	assert.equal(reusableSingleObservation(record(), 5, true, "甲"), false);
	const displayedOnly = record([{ ...page(), selections: [{ text: "乙" }] }]);
	assert.equal(reusableSingleObservation(displayedOnly, 5, false, "甲"), false);
	assert.equal(reusableSingleObservation(displayedOnly, 5, false, "乙"), true);
});

test("原策略对照只复用预算足够的记录，非法预算拒绝", () => {
	assert.equal(reusableSingleObservation(record([page(true)]), 5, true), false);
	assert.equal(
		reusableSingleObservation(record([page()], true, "", 5), 3, true),
		true,
	);
	assert.equal(reusableSingleObservation(undefined, 0), false);
	assert.throws(() => reusableSingleObservation(record(), -1));
	assert.throws(() => reusableSingleObservation(record(), 0.5));
});
