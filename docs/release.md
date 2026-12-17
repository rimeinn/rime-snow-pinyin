# 发布与安装包

发布由 [release.yml](../.github/workflows/release.yml) 执行，必须通过十一套方案的双内核功能门禁、性能门禁和桌面键位图 helper 构建。

## 通用包

- `snow-pinyin.zip`：原有五套方案、公共词典、反查依赖、共享 Lua 运行库和三平台桌面 helper，可独立安装。
- `snow-pinyin-extra.zip`：冰雪兰拼、冰雪兰道、冰雪鹤拼、冰雪鹤道、冰雪莲道、冰雪鹮道及专用配置、固顶、索引和键位图。先安装同一轮发布的主包，再解压 extra 到同一个 Rime 用户目录，加入所需方案并重新部署。
- `snow-pinyin-full.zip`：主包与 extra 的完整合并，包含全部十一套方案及公共依赖，可独立安装。元书用户直接下载或导入这一份 ZIP，选择导入后的方案目录，启用所需方案并重新部署，无需依次导入两包。

三个 ZIP 均直接以方案文件和 `lua/` 为根目录，没有额外包装目录。extra 与主包没有重名文件，也不复制公共大词典或 Lua 运行库；不能单独安装，不能假定能叠加到任意旧版上游包。元书分别导入两个 ZIP 不保证自动合并，手机用户优先使用完整版。经典冰雪键道、冰雪三拼共用的两份笔画棱镜虽然带 `snow_landao`／`snow_lanpin` 前缀，仍随主包提供。依赖按 YAML 引用展开，不只按文件名前缀拆分。

## 皮肤、预览与鸿蒙

`snow-pinyin-skins-hamster.zip`、`snow-pinyin-skins-trime.zip`、`snow-pinyin-skins-chaoyue.zip` 分别提供元书、同文、超越皮肤，各含七组布局、亮暗配色、九宫格与九份键位图。超越合集内为七份可独立导入的主题 ZIP，详见[鸿蒙皮肤](chaoyue-skins.md)。皮肤不携带方案或公共词典，不分主包与番外包。

`snow-pinyin-build.zip` 是合并全部方案的预览编译包。鸿蒙超越通过应用注册文件安装专用包，不能使用普通 ZIP 的叠加安装方式，因此 `snow-pinyin-chaoyue.zip` 保持十一套方案的完整包，并继续通过双内核及缺分包源码兜底验证。

## 本地检查

```powershell
bun install --cwd scripts --frozen-lockfile
bun scripts/prepare-runtime-assets.ts
bun test ./scripts/package-release.test.ts ./scripts/package-chaoyue.test.ts ./scripts/publish-gitee-release.test.ts ./scripts/workflows.test.ts
bun scripts/package-release.ts
```

本地产物位于忽略的 `output/release-packages/`。正式发布使用 `--require-helpers --output-dir=.`，要求 CI 矩阵提供 Windows、macOS、Linux helper 和 Windows launcher DLL；本地试包不替代正式附件。

`lua/snow/brackets/*.txt`、`lua/snow/connectors/*.txt` 是从已跟踪词典和生成器重建的运行时索引，只随安装包分发，不进入 Git。`link.ts`、测试暂存、鸿蒙打包和性能采集会在缺失时生成相应索引。修改词典或生成规则后显式重跑生成命令，CI 的 `--check` 检查保证其与当前配置一致。下载源码后手动部署前也须先生成索引。

版本号只由 `bun scripts/version.ts <版本>` 更新。发布前获取上游标签，沿用上游最新标签，不独立递增。发布仅推送本 fork 的 GitHub 与 Gitee；每次推送前运行 `git swap auto`，使用显式 SSH URL，推送后确认两端提交一致。正式发布应逐项下载两端八个附件并核对哈希。

每次发布或补传完整版后，在本机固定保留 `output/release-packages/snow-pinyin-full.zip`，作为最新正式完整版的唯一副本。CI 发布也要将正式附件下载回本机；确认新包与 GitHub、Gitee 两端的 SHA-256 一致后，用新包替换旧包，清理本次临时 full 副本，不保留带日期或版本后缀的历史完整版。新包下载或核验失败时保留旧包，排除故障后再替换。

## 双端 CI 发布

标签推送及手动指定 `release_tag` 的发布流程均将同一批八个 ZIP 上传到 GitHub `ChenZhu-Xie/rime-snow-pinyin` 与 Gitee `xie-chenzhu/rime-snow-pinyin`，其中包含新增的完整版。GitHub 仍使用工作流自带的 `GITHUB_TOKEN`；Gitee 使用本 fork 的 Actions secret `GITEE_TOKEN`，需具备目标仓库 Release 与附件的读写权限。未配置时发布明确失败，不静默跳过 Gitee。

Gitee 复用 GitHub Release 的标签、标题和正文；不存在则创建，已存在则更新并只替换同名附件，保留其他附件和 Release。标签须按原流程推送到两端，手动重建附件不移动标签。GitHub 上传成功后调用 `bun scripts/publish-gitee-release.ts`，从 GitHub Release 读取元数据，上传当前构建的同一批文件并下载核对 SHA-256。
