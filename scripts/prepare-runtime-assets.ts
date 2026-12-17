import { ROOT } from "./lib/paths";
import { prepareRuntimeAssets } from "./lib/runtime-assets";
import { schemes } from "./ci-scope";

const schema = process.argv
	.find((arg) => arg.startsWith("--schema="))
	?.slice(9);
if (schema && !schemes.some((entry) => entry.schema === schema))
	throw new Error(`Unknown schema: ${schema}`);
prepareRuntimeAssets(ROOT, schema, !process.argv.includes("--if-missing"));
