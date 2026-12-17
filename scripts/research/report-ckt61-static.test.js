"use strict";
const { test } = require("node:test"),
	assert = require("node:assert/strict");
const fs = require("node:fs"),
	path = require("node:path"),
	os = require("node:os");
const { SCHEMES } = require("./ckt_v6_production.js");
const contract = require("../data/ckt61-contract.json");
const { report } = require("./report-ckt61-static.js");
test("all four profiles anchor the reference mean and reject mixed source snapshots", () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ckt61-report-"));
	try {
		for (const [i, id] of SCHEMES.entries())
			fs.writeFileSync(
				path.join(dir, id + ".json"),
				JSON.stringify({
					name: id,
					taskHash: "same",
					sourceHashes: { source: "same" },
					motorHashes: { motor: "same" },
					coverage: [{ massCoverage: 1 }],
					missing: [],
					limitations: [],
					scenarios: {
						central: {
							profiles: Object.fromEntries(
								Object.keys(contract.profiles).map((g) => [
									g,
									{ motor: 100 + i, cognitive: 50, keys: 2 },
								]),
							),
						},
					},
				}),
			);
		const r = report(dir);
		assert.equal(r.fullCoverage, true);
		for (const p of Object.values(r.matrix.central))
			assert.ok(
				Math.abs(
					(p.scores["classic-shape"] + p.scores["classic-tone"]) / 2 - 10,
				) < 1e-10,
			);
		const file = path.join(dir, SCHEMES[0] + ".json"),
			data = JSON.parse(fs.readFileSync(file));
		data.sourceHashes.source = "changed";
		fs.writeFileSync(file, JSON.stringify(data));
		assert.throws(() => report(dir), /mixed source/);
	} finally {
		fs.rmSync(dir, { recursive: true });
	}
});
