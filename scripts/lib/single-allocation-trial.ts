import assert from "node:assert/strict";
import {
	cpSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { RimeCandidateOracle } from "./rime-candidate-oracle";
import { copyRimeDependencies } from "./rime-dependencies";
import { rootPath } from "./paths";
import { physicalKeys } from "./character-first-choice";

export function prepareAllocationSource(source: string) {
	mkdirSync(join(source, "spec/fixtures"), { recursive: true });
	for (const name of readdirSync(rootPath()))
		if (/^snow_.*\.(yaml|txt)$/.test(name) && !name.endsWith(".custom.yaml"))
			cpSync(rootPath(name), join(source, name));
	cpSync(rootPath("lua"), join(source, "lua"), {
		recursive: true,
		filter: (p) => !p.replaceAll("\\", "/").includes("/lua/snow/bin"),
	});
	cpSync(
		rootPath("spec/fixtures/default.yaml"),
		join(source, "spec/fixtures/default.yaml"),
	);
	copyRimeDependencies(rootPath(), source);
}

export function installAllocationFilter(
	source: string,
	changes: Map<string, string>,
	livePath?: string,
) {
	const owners = [...changes]
		.map(([text, code]) => `[${JSON.stringify(code)}]=${JSON.stringify(text)}`)
		.join(",\n");
	writeFileSync(
		join(source, "lua/snow/allocation_trial.lua"),
		`-- 隔离实验：原候选排序，最多检查100项，不合成候选。
local snow = require "snow.snow"
${livePath ? "local owners_path = " + JSON.stringify(livePath.replaceAll("\\", "/")) : "local owners = {" + owners + "}"}
local filter = {}
function filter.tags_match(segment) return segment:has_tag("abc") end
function filter.func(translation, env)
 local context = env.engine.context
 local code = (snow.current(context) or "") .. (context:get_property("shape_input") or "")
 ${livePath ? "local owners = assert(loadfile(owners_path))()" : ""}
 local target = owners[code]
 if not target then for c in translation:iter() do yield(c) end; return end
 local pending, emitted = {}, false
 for c in translation:iter() do
  if emitted then yield(c)
  elseif (c.comment or ""):find("📌",1,true) or (c.comment or ""):find("📍",1,true) or utf8.len(c.text) ~= 1 or c.type == "user_phrase" then
   for _, p in ipairs(pending) do yield(p) end; pending={}; yield(c); emitted=true
  elseif c.text == target then
   yield(c); for _, p in ipairs(pending) do yield(p) end; pending={}; emitted=true
  else
   pending[#pending+1]=c
   if #pending>=100 then for _,p in ipairs(pending) do yield(p) end; pending={}; emitted=true end
  end
 end
 for _,p in ipairs(pending) do yield(p) end
end
return filter
`,
	);
	let inserted = 0;
	for (const name of readdirSync(source).filter((n) => n.endsWith(".yaml"))) {
		const p = join(source, name),
			content = readFileSync(p, "utf8");
		if (content.includes("    - lua_filter@*snow.postpone")) {
			writeFileSync(
				p,
				content.replace(
					"    - lua_filter@*snow.postpone",
					"    - lua_filter@*snow.allocation_trial\n    - lua_filter@*snow.postpone",
				),
			);
			inserted++;
		}
	}
	assert.ok(inserted);
}

export const allocationOptions = {
	popping: true,
	buffered: false,
	character: false,
	ascii_mode: false,
	full_shape: false,
	traditionalization: false,
};
export function queryAllocation(
	oracle: RimeCandidateOracle,
	text: string,
	code: string,
	fresh = false,
) {
	const prefixes: any[] = [];
	const result = oracle.observeUncached(code, fresh, (prefix, row) =>
		prefixes.push({ code: prefix, ...row }),
	);
	const choice = prefixes.find(
		(r) => r.completed && (r.commit || r.candidates[0]) === text,
	);
	return {
		text,
		code,
		choice: choice
			? { code: choice.code, keys: physicalKeys(choice.code) }
			: null,
		result,
		prefixes,
	};
}
