import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	publishGiteeRelease,
	RELEASE_ASSET_NAMES,
} from "./publish-gitee-release";

const directories: string[] = [];
afterEach(() => {
	for (const directory of directories.splice(0))
		rmSync(directory, { recursive: true, force: true });
});

function fixture(
	options: {
		existing?: boolean;
		lookupStatus?: number;
		missingTag?: boolean;
		corruptGithub?: boolean;
		corruptGitee?: boolean;
	} = {},
) {
	const directory = mkdtempSync(join(tmpdir(), "snow-release-"));
	directories.push(directory);
	for (const name of RELEASE_ASSET_NAMES)
		writeFileSync(join(directory, name), `测试附件 ${name}`);
	const calls: { url: string; method: string; init?: RequestInit }[] = [];
	const github = {
		id: 1,
		tag_name: "v0.3.14",
		name: "冰雪拼音 v0.3.14",
		body: "十一套方案与完整安装包",
		prerelease: false,
		assets: RELEASE_ASSET_NAMES.map((name, id) => ({
			id,
			name,
			browser_download_url: `https://github.com/ChenZhu-Xie/rime-snow-pinyin/releases/download/v0.3.14/${name}`,
		})),
	};
	const uploaded = new Map<number, Blob>();
	const fetcher = async (
		url: string,
		init?: RequestInit,
	): Promise<Response> => {
		const method = init?.method || "GET";
		calls.push({ url, method, init });
		const path = new URL(url).pathname;
		if (url.startsWith("https://api.github.com/")) return Response.json(github);
		if (url.startsWith("https://github.com/"))
			return new Response(
				options.corruptGithub
					? "错误附件"
					: `测试附件 ${path.split("/").at(-1)}`,
			);
		expect(new Headers(init?.headers).get("Authorization")).toBe(
			"Bearer test-token",
		);
		if (path.endsWith("/tags"))
			return Response.json(
				options.missingTag ? [] : [{ name: github.tag_name }],
			);
		if (path.includes("/releases/tags/")) {
			const status = options.lookupStatus ?? (options.existing ? 200 : 404);
			return Response.json({ id: 42 }, { status });
		}
		if (
			(path.endsWith("/releases") || path.endsWith("/releases/42")) &&
			method !== "GET"
		)
			return Response.json({ id: 42 });
		if (path.endsWith("/attach_files") && method === "GET")
			return Response.json(
				options.existing
					? [
							{ id: 99, name: "snow-pinyin-full.zip" },
							{ id: 100, name: "用户保留的其他附件.zip" },
						]
					: [],
			);
		if (method === "DELETE") return new Response(null, { status: 204 });
		if (path.endsWith("/attach_files") && method === "POST") {
			const file = (init!.body as FormData).get("file") as File;
			expect(RELEASE_ASSET_NAMES).toContain(file.name);
			const id = uploaded.size + 1;
			uploaded.set(id, file);
			return Response.json({ id, name: file.name });
		}
		if (path.endsWith("/download")) {
			const id = Number(path.split("/").at(-2));
			return new Response(options.corruptGitee ? "错误附件" : uploaded.get(id));
		}
		throw new Error(`意外请求 ${method} ${path}`);
	};
	return {
		args: {
			tag: github.tag_name,
			token: "test-token",
			githubToken: "github-token",
			directory,
			fetcher,
		},
		calls,
		github,
		uploaded,
	};
}

test("新发布复用 GitHub 元数据，八个同批附件全部上传并下载核验", async () => {
	const { args, calls, github, uploaded } = fixture();
	await publishGiteeRelease(args);
	expect(uploaded.size).toBe(8);
	const create = calls.find(
		(call) => call.method === "POST" && call.url.endsWith("/releases"),
	)!;
	expect(JSON.parse(create.init!.body as string)).toEqual({
		tag_name: github.tag_name,
		name: github.name,
		body: github.body,
		prerelease: false,
		target_commitish: github.tag_name,
	});
	expect(calls.filter((call) => call.url.endsWith("/download"))).toHaveLength(
		8,
	);
});

test("覆盖既有 Release 仅删除同名附件，保留其他附件且不移动标签", async () => {
	const { args, calls } = fixture({ existing: true });
	await publishGiteeRelease(args);
	const update = calls.find((call) => call.method === "PATCH")!;
	expect(JSON.parse(update.init!.body as string)).not.toHaveProperty(
		"target_commitish",
	);
	expect(
		calls.filter((call) => call.method === "DELETE").map((call) => call.url),
	).toEqual([
		"https://gitee.com/api/v5/repos/xie-chenzhu/rime-snow-pinyin/releases/42/attach_files/99",
	]);
});

test("鉴权失败不能当成 Release 不存在而创建", async () => {
	const { args, calls } = fixture({ lookupStatus: 403 });
	await expect(publishGiteeRelease(args)).rejects.toThrow("HTTP 403");
	expect(calls.every((call) => call.method === "GET")).toBe(true);
});

test("Gitee 缺少标签时拒绝发布，防止 API 意外创建标签", async () => {
	const { args, calls } = fixture({ missingTag: true });
	await expect(publishGiteeRelease(args)).rejects.toThrow("请先推送同一标签");
	expect(calls.every((call) => call.method === "GET")).toBe(true);
});

test("GitHub 或 Gitee 下载内容与本地不同均失败", async () => {
	for (const options of [{ corruptGithub: true }, { corruptGitee: true }]) {
		const { args } = fixture(options);
		await expect(publishGiteeRelease(args)).rejects.toThrow("SHA-256 不匹配");
	}
});

test("缺少 token 或 full 附件时在远端变更前失败", async () => {
	const { args, calls } = fixture();
	await expect(publishGiteeRelease({ ...args, token: "" })).rejects.toThrow(
		"GITEE_TOKEN",
	);
	rmSync(join(args.directory, "snow-pinyin-full.zip"));
	await expect(publishGiteeRelease(args)).rejects.toThrow("发布附件缺失或为空");
	expect(calls).toHaveLength(0);
});
