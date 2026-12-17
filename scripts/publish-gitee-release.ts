import { createHash } from "node:crypto";
import { resolve } from "node:path";

export const RELEASE_ASSET_NAMES = [
	"snow-pinyin.zip",
	"snow-pinyin-extra.zip",
	"snow-pinyin-full.zip",
	"snow-pinyin-build.zip",
	"snow-pinyin-chaoyue.zip",
	"snow-pinyin-skins-hamster.zip",
	"snow-pinyin-skins-trime.zip",
	"snow-pinyin-skins-chaoyue.zip",
];
const GITHUB = "https://api.github.com/repos/ChenZhu-Xie/rime-snow-pinyin";
const GITEE = "https://gitee.com/api/v5/repos/xie-chenzhu/rime-snow-pinyin";

type Asset = { id: number; name: string; browser_download_url: string };
type Release = {
	id: number;
	tag_name: string;
	name: string;
	body: string;
	prerelease: boolean;
	assets: Asset[];
};
type Options = {
	tag: string;
	token: string;
	githubToken: string;
	directory?: string;
	fetcher?: (url: string, init?: RequestInit) => Promise<Response>;
};

export async function publishGiteeRelease({
	tag,
	token,
	githubToken,
	directory = ".",
	fetcher = fetch,
}: Options) {
	if (!token) throw new Error("缺少 Actions secret GITEE_TOKEN");
	if (!tag || !githubToken) throw new Error("缺少 RELEASE_TAG 或 GH_TOKEN");
	const files = RELEASE_ASSET_NAMES.map((name) =>
		Bun.file(resolve(directory, name)),
	);
	for (const file of files)
		if (!(await file.exists()) || file.size === 0)
			throw new Error(`发布附件缺失或为空：${file.name}`);

	async function request(url: string, init: RequestInit = {}) {
		const response = await fetcher(url, {
			...init,
			signal: AbortSignal.timeout(300_000),
		});
		if (!response.ok)
			throw new Error(
				`发布请求失败：${init.method || "GET"} ${url} HTTP ${response.status}`,
			);
		return response;
	}
	async function gitee(path: string, init: RequestInit = {}) {
		return request(`${GITEE}${path}`, {
			...init,
			headers: { Authorization: `Bearer ${token}`, ...init.headers },
		});
	}
	const github: Release = await (
		await request(`${GITHUB}/releases/tags/${encodeURIComponent(tag)}`, {
			headers: { Authorization: `Bearer ${githubToken}` },
		})
	).json();
	if (github.tag_name !== tag) throw new Error("GitHub Release 标签不匹配");
	for (const name of RELEASE_ASSET_NAMES)
		if (!github.assets.some((asset) => asset.name === name))
			throw new Error(`GitHub Release 缺少附件：${name}`);

	// 只允许在已推送的标签上发布，避免 API 从默认分支意外创建标签。
	let foundTag = false;
	for (let page = 1; ; page++) {
		const tags: { name: string }[] = await (
			await gitee(`/tags?per_page=100&page=${page}`)
		).json();
		if (tags.some((entry) => entry.name === tag)) {
			foundTag = true;
			break;
		}
		if (tags.length < 100) break;
	}
	if (!foundTag) throw new Error(`Gitee 缺少标签 ${tag}，请先推送同一标签`);

	const lookup = await fetcher(
		`${GITEE}/releases/tags/${encodeURIComponent(tag)}`,
		{
			headers: { Authorization: `Bearer ${token}` },
			signal: AbortSignal.timeout(30_000),
		},
	);
	if (!lookup.ok && lookup.status !== 404)
		throw new Error(`读取 Gitee Release 失败：HTTP ${lookup.status}`);
	const existing: Release | undefined = lookup.ok
		? await lookup.json()
		: undefined;
	const release: Release = await (
		await gitee(existing ? `/releases/${existing.id}` : "/releases", {
			method: existing ? "PATCH" : "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tag_name: tag,
				name: github.name,
				body: github.body || "",
				prerelease: github.prerelease,
				...(!existing ? { target_commitish: tag } : {}),
			}),
		})
	).json();
	const attachments = `/releases/${release.id}/attach_files`;
	const oldAssets: Asset[] = [];
	for (let page = 1; ; page++) {
		const batch: Asset[] = await (
			await gitee(`${attachments}?per_page=100&page=${page}`)
		).json();
		oldAssets.push(...batch);
		if (batch.length < 100) break;
	}
	const sha256 = (bytes: Uint8Array) =>
		createHash("sha256").update(bytes).digest("hex");
	for (const [index, name] of RELEASE_ASSET_NAMES.entries()) {
		const expected = sha256(new Uint8Array(await files[index].arrayBuffer()));
		const githubAsset = github.assets.find((asset) => asset.name === name)!;
		const githubBytes = new Uint8Array(
			await (await request(githubAsset.browser_download_url)).arrayBuffer(),
		);
		if (sha256(githubBytes) !== expected)
			throw new Error(`GitHub 附件 SHA-256 不匹配：${name}`);
		for (const asset of oldAssets.filter((asset) => asset.name === name))
			await gitee(`${attachments}/${asset.id}`, { method: "DELETE" });
		const form = new FormData();
		form.append(
			"file",
			new File([files[index]], name, { type: "application/zip" }),
		);
		const uploaded: Asset = await (
			await gitee(attachments, { method: "POST", body: form })
		).json();
		const bytes = new Uint8Array(
			await (
				await gitee(`${attachments}/${uploaded.id}/download`)
			).arrayBuffer(),
		);
		if (sha256(bytes) !== expected)
			throw new Error(`Gitee 附件 SHA-256 不匹配：${name}`);
		console.log(`${name}：GitHub／Gitee SHA-256 ${expected}`);
	}
}

if (import.meta.main)
	await publishGiteeRelease({
		tag: process.env.RELEASE_TAG || "",
		token: process.env.GITEE_TOKEN || "",
		githubToken: process.env.GH_TOKEN || "",
	});
