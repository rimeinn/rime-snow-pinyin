import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const bracketSchemas = [
	"snow_landao",
	"snow_lanpin",
	"snow_liandao",
	"snow_jiandao",
	"snow_sanpin",
];

export function runtimeAssetFiles(source: string, schema?: string): string[] {
	const settings = JSON.parse(
		readFileSync(join(source, "config/connector-trial.json"), "utf8"),
	) as {
		schemas: Record<string, { keys: Record<string, { singleOnly?: boolean }> }>;
	};
	const files = bracketSchemas.map((id) => `lua/snow/brackets/${id}.txt`);
	if (!schema || bracketSchemas.includes(schema))
		files.push("lua/snow/brackets/words.txt");
	for (const [id, config] of Object.entries(settings.schemas)) {
		for (const key of Object.keys(config.keys))
			files.push(`lua/snow/connectors/${id}_${key}.txt`);
		if (config.keys["["]?.singleOnly)
			files.push(`lua/snow/connectors/${id}_single.txt`);
	}
	return files.filter(
		(name) =>
			!schema ||
			name === "lua/snow/brackets/words.txt" ||
			name.includes(`/${schema}.`) ||
			name.includes(`/${schema}_`),
	);
}

export function prepareRuntimeAssets(
	source: string,
	schema?: string,
	force = false,
) {
	for (const [generator, directory] of [
		["generate-brackets.ts", "/brackets/"],
		["generate-connectors.ts", "/connectors/"],
	]) {
		const files = runtimeAssetFiles(source, schema).filter((name) =>
			name.includes(directory),
		);
		if (
			!files.length ||
			(!force && files.every((name) => existsSync(join(source, name))))
		)
			continue;
		execFileSync(
			process.execPath,
			[
				join(source, "scripts", generator),
				...(schema ? [`--schema=${schema}`] : []),
			],
			{
				cwd: source,
				stdio: "inherit",
				windowsHide: true,
			},
		);
	}
}
