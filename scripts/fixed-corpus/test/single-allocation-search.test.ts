import assert from "node:assert/strict";
import { test } from "node:test";
import {
	allocationProposals,
	allocationOverrides,
} from "../../lib/single-allocation-search";

test("拒绝第一条链后可继续寻找替代链，原分配不被修改", () => {
	const original = new Map([
		["甲", "a"],
		["乙", "b"],
	]);
	const proposals = [
		...allocationProposals(
			{ 甲: ["a", "b", "c"], 乙: ["b", "d"], 丙: ["a"] },
			"丙",
			original,
		),
	];
	assert.equal(proposals.length, 2);
	assert.deepEqual(
		[...original],
		[
			["甲", "a"],
			["乙", "b"],
		],
	);
	assert.equal(proposals[0].get("乙"), "d");
	assert.equal(proposals[1].get("甲"), "c");
	assert.equal(proposals[1].get("乙"), "b");
	for (const proposal of proposals)
		assert.equal(new Set(proposal.values()).size, proposal.size);
});
test("封闭碰撞环无空码可增广时终止且不丢旧字", () => {
	const original = new Map([
		["甲", "a"],
		["乙", "b"],
	]);
	assert.deepEqual(
		[
			...allocationProposals(
				{ 甲: ["a", "b"], 乙: ["b", "a"], 丙: ["a", "b"] },
				"丙",
				original,
			),
		],
		[],
	);
	assert.equal(original.size, 2);
});
test("成功增广后保护已补齐字，后续链可整体移动它", () => {
	const original = new Map([
		["甲", "a"],
		["丙", "b"],
	]);
	const result = [
		...allocationProposals(
			{ 甲: ["a"], 丙: ["b", "c"], 丁: ["b"] },
			"丁",
			original,
		),
	];
	assert.equal(result.length, 1);
	assert.deepEqual(
		[...result[0]],
		[
			["甲", "a"],
			["丙", "c"],
			["丁", "b"],
		],
	);
});
test("前缀退化字不在原增广链中时，可单独改道且保留新增字", () => {
	const proposal = new Map([
		["炜", "peou"],
		["新增", "peoi"],
	]);
	const repairs = [
		...allocationProposals(
			{ 炜: ["peou", "peo"], 新增: ["peoi"] },
			"炜",
			proposal,
		),
	];
	assert.equal(repairs.length, 1);
	assert.equal(repairs[0].get("炜"), "peo");
	assert.equal(repairs[0].get("新增"), "peoi");
	assert.equal(proposal.get("炜"), "peou");
});

test("保护原码位必须进入运行时差量，不能当成未修改而忽略", () => {
	const original = new Map([
		["甍", "mliiv"],
		["萌", "mli"],
	]);
	const assigned = new Map(original);
	assigned.set("幪", "mliai");
	assert.deepEqual(
		[...allocationOverrides(original, assigned)],
		[["幪", "mliai"]],
	);
	assert.deepEqual(
		[...allocationOverrides(original, assigned, new Set(["甍"]))],
		[
			["甍", "mliiv"],
			["幪", "mliai"],
		],
	);
	assert.equal(original.has("幪"), false);
});
test("保护字后来改道时，只在最终分配码位保留一个排序目标", () => {
	const original = new Map([["甲", "ab"]]);
	const assigned = new Map([["甲", "ac"]]);
	assert.deepEqual(
		[...allocationOverrides(original, assigned, new Set(["甲"]))],
		[["甲", "ac"]],
	);
});
