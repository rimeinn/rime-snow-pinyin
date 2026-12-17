import { readFileSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { selectableAba, progressive } from "./ckt-common-audit";
const { launch } = require("./benchmark-ckt61-resident.js");
const { loadMotor } = require("../research/ckt_v6_motor_adapter.js");
const root =
		process.argv[2] ||
		"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark",
	file = "output/ckt61-progressive/inputs/rc26-shape.sbs.json";
const options = {
	algorithm: "progressive",
	standardFixed: true,
	lengthBalance: true,
};
const worker = launch(
	resolve("output/ckt61-speed/rust-target/release/ckt61-stream.exe"),
	[
		file,
		join(root, "tools/ckt_v4_upstream_role_tables.json"),
		join(
			root,
			"research/.cache/ckt-long-code-audit-20261118/error-profile-all-roles.json",
		),
	],
);
let actual: any;
try {
	await worker.ready;
	const alpha = "abcdefghijklmnopqrstuvwxyz";
	actual = await worker.request({
		id: "validate-production",
		layout: { initial: alpha, final: alpha },
		options: { ...options, allOutcomes: true },
	});
} finally {
	worker.child.stdin.end();
	if (worker.child.exitCode === null)
		await new Promise((r) => worker.child.once("exit", r));
}
const d = selectableAba(JSON.parse(readFileSync(file, "utf8")));
const motor = loadMotor(root, {
	blockError: true,
	calibration: JSON.parse(
		readFileSync(
			"output/ckt61-base99/templates/motor-calibration.json",
			"utf8",
		),
	),
});
const expected = progressive(d, motor.scalarNative, undefined, options);
let fields = 0;
for (let ti = 0; ti < expected.length; ti++)
	for (let k = 0; k < 7; k++) {
		const a = actual.allOutcomes[ti][k],
			b = expected[ti][k];
		if (
			typeof a === "number"
				? Math.abs(a - b) > 1e-10 * Math.max(1, Math.abs(b))
				: a !== b
		)
			throw Error(`production task ${ti}/${k}: ${a} != ${b}`);
		fields++;
	}
const result = {
	validatedTasks: expected.length,
	validatedFields: fields,
	options,
	peakMiB: process.resourceUsage().maxRSS / 1024,
	definition:
		"strict ABA metadata, standard two-key character pins, SBS competition, six-slot balanced paging",
};
writeFileSync(
	"output/ckt61-progressive/production-validation.json",
	JSON.stringify(result, null, 2),
);
console.log(JSON.stringify(result));
