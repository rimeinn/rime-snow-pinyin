"use strict";
const fs = require("node:fs"),
	path = require("node:path"),
	crypto = require("node:crypto");
const root =
	process.argv[2] ||
	"D:/C2D/Desktop/Code/Lua/inputMethod/shuangpin-layout-benchmark";
const output = path.resolve("output/ckt61-current/profile-rust");
fs.mkdirSync(path.join(output, "src"), { recursive: true });
const source = path.join(
	root,
	"research/ckt-v4-core/src/bin/score-untoned-r2-v52-stream.rs",
);
let s = fs.readFileSync(source, "utf8");
function replace(a, b) {
	if (!s.includes(a)) throw Error("profile patch anchor missing: " + a);
	s = s.replace(a, b);
}
replace(
	") -> Result<[Track; 4], String> {",
	") -> Result<([Track; 4], serde_json::Value), String> {\n let began=Instant::now(); let mut bucket_ms=[0f64;2]; let mut route_ms=[0f64;4]; let mut bucket_build_ms=0f64;",
);
replace(
	"let mut active = mode.priority.clone();",
	"let code_ms=began.elapsed().as_secs_f64()*1000.0;\n let mut active = mode.priority.clone();",
);
replace(
	"for order in 2..=6 {",
	"for order in 2..=6 {\n let bucket_start=Instant::now();",
);
replace(
	"for ((pool, _), rows) in buckets {",
	"bucket_build_ms+=bucket_start.elapsed().as_secs_f64()*1000.0;\n for ((pool, _), rows) in buckets {\n let rank_start=Instant::now();",
);
replace(
	"        }\r\n        let mut next = Vec::new();",
	"          bucket_ms[if pool<3 {0}else{1}]+=rank_start.elapsed().as_secs_f64()*1000.0;\r\n        }\r\n        let mut next = Vec::new();",
);
replace(
	"            let range = st.first_code..st.first_code + st.count;",
	"            let route_start=Instant::now();\n            let range = st.first_code..st.first_code + st.count;",
);
replace(
	"        }\r\n        active = next;",
	"            route_ms[r.kind]+=route_start.elapsed().as_secs_f64()*1000.0;\r\n        }\r\n        active = next;",
);
replace(
	"    let mut tracks: [Track; 4]",
	"    let aggregate_start=Instant::now();\n    let mut tracks: [Track; 4]",
);
replace(
	"    Ok(tracks)",
	'    Ok((tracks,json!({"codeMs":code_ms,"bucketBuildMs":bucket_build_ms,"rankMsCharWords":bucket_ms,"routeMsByLength":route_ms,"aggregateMs":aggregate_start.elapsed().as_secs_f64()*1000.0,"totalMs":began.elapsed().as_secs_f64()*1000.0})))',
);
replace(
	"        let mut all = Vec::new();",
	"        let mut all = Vec::new(); let mut profiles=Vec::new();",
);
replace(
	"let tracks = evaluate(mode, &request.state, &motor, &errors)?;",
	"let (tracks,profile) = evaluate(mode, &request.state, &motor, &errors)?;profiles.push(profile);",
);
replace(
	'json!({"id":request.id,"score":',
	'json!({"profile":profiles,"id":request.id,"score":',
);
fs.writeFileSync(path.join(output, "src/main.rs"), s);
fs.writeFileSync(
	path.join(output, "Cargo.toml"),
	`[package]\nname="ckt52-profile"\nversion="0.1.0"\nedition="2024"\n[dependencies]\nckt-v4-core={path=${JSON.stringify(path.join(root, "research/ckt-v4-core").replaceAll("\\", "/"))}}\nserde={version="1.0",features=["derive"]}\nserde_json="1.0"\nbase64="0.22"\n[profile.release]\ncodegen-units=1\nlto="thin"\n`,
);
fs.writeFileSync(
	path.join(output, "source.json"),
	JSON.stringify(
		{
			source,
			sha256: crypto
				.createHash("sha256")
				.update(fs.readFileSync(source))
				.digest("hex"),
			note: "instrumented copy; original source untouched; timer overhead included",
		},
		null,
		2,
	),
);
console.log(output);
