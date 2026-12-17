# 冰雪拼音开发约定

始终用中文回复。README 以上游正文为底，仅补番外方案和叠加安装说明。`README_CN.md` 由 `bun scripts/generate-gitee-readme.ts` 生成。中文使用直角引号「」，每个 Markdown 段落和列表项各占一行。

## 分支与资源

`main` 保留完整研究历史、原 README、语料和评测报告。`send_prepare` 是日常开发分支，从 `send` 建立，后续改动正常追加提交，不为保持单提交而反复 amend 或强推。`send` 是面向上游 PR 的发送分支，保持相对上游 `main` 只有一个提交；仅在明确整理或同步发送版本时，将 `send_prepare` 的累计改动压缩更新到 `send`，不因日常开发自动改写它。两条分支只保留运行代码、方案、必要资源、生成器、回归测试及当前使用文档；辅助工具保留源码与独立算法测试，使用说明见 `docs/tools.md`；语料、探针大数据、生成报告、缓存和编译产物留在 `main` 或外部输入目录，不改写本仓库 `main`。

冻结布局码表与公共词典是生产输入，继续跟踪；`lua/snow/brackets/*.txt`、`lua/snow/connectors/*.txt` 从词典重建，只随安装包分发。临时产物放在被忽略的 `output/`，不要重新提交研究数据。

## 本地命令

```powershell
bun install --cwd scripts --frozen-lockfile
bun scripts/prepare-runtime-assets.ts
bun run --cwd scripts typecheck
bun run --cwd scripts check:format
bun run --cwd scripts test:corpus
bun scripts/check-pinyin-dict.ts
bun scripts/generate-gitee-readme.ts --check
bun scripts/generate-skins.ts output/skins --backend chaoyue
bun test ./scripts/fixed-corpus/test/chaoyue-skins.test.ts
bun test ./scripts/package-release.test.ts ./scripts/package-chaoyue.test.ts ./scripts/publish-gitee-release.test.ts ./scripts/workflows.test.ts
bun scripts/package-release.ts
```

命令在仓库根目录执行，依赖位于 `scripts/`；`justfile` 提供定向生成任务。路径由 `scripts/lib/paths.ts` 定位。反查需初始化 `deps/rime-radical-pinyin`。更改语义时同步生成器、产物、文档和测试。

## 方案与编码合同

对话和文档优先用方案全称，其次简称，再次完整 `schema_id`，不省略 `snow_`。原有五套为冰雪四拼、冰雪三拼、冰雪一拼、冰雪键道、冰雪清韵；番外为冰雪兰拼、冰雪兰道、冰雪鹤拼、冰雪鹤道、冰雪莲道、冰雪鹮道。

- 冰雪兰道、冰雪兰拼：冻结 `10aaf1dda23f` 无调 21×21，形辅序 `12/231/23`、调辅序 `12/213/21`，见 [docs/landao.md](docs/landao.md)。
- 冰雪鹤道、冰雪鹤拼：冻结 `FINAL_M2_D2_CGX` 无调 21×26，形辅序 `12/12/24`、调辅序 `21/12/21`，见 [docs/hedao.md](docs/hedao.md)。
- 冰雪莲道：冻结 `T2121-WSX4-G8-M15-NV-QR` 带调 21×21，形辅序 `21/231/14`，见 [docs/liandao.md](docs/liandao.md)。
- 冰雪鹮道：冻结 `T2126-QAZ7-M15-RP34-ER` 带调 21×26，形辅序 `21/12/42`，见 [docs/huandao.md](docs/huandao.md)。
- 经典冰雪键道、冰雪三拼保留经典实码、二简先行和 630 二字词合同。通用资格及功能偏好覆盖八套双拼，须按各自编码独立生成。
- `shapeKeysByMeaning` 按「折横撇竖点」，`toneKeysByTone` 按「一二三四轻」，禁止无语义的 `slotKeys`。21×26 为 `AEUIO ↔ IEUAO`，21×21 为 `AVUIO ↔ IVUAO`，必须通过 `42310` 与往返回归。抽象形辅用 `scripts/lib/auxiliary-semantics-core.js` 转换。
- 五套 21×21 按一简→105 个声辅字→普通声韵二码分配，一简不加功能倍率，单字只用本字本读音权重，见 [docs/fixed-vocabulary.md](docs/fixed-vocabulary.md)。三键简词唯一归属，标准四码二字词及其补辅保留。单字 `[` 使用待确认「是→上」、补辅撤销及顶屏，不接原生学习；易记入口边界见 [docs/easy-shortcuts.md](docs/easy-shortcuts.md)。

改映射时同步代数、固顶、简码归属、字母数字、空桶提示、连接索引、部件提示、导航、键位图和候选测试。上游功能先理解语义，再按本地布局重推，遵循 [docs/upstream-integration.md](docs/upstream-integration.md)。

## 验证

禁止在本机、WSL、Docker 运行 Mira 或 `bun scripts/test.ts`。先做静态、生成和语料检查，推送后只通过 GitHub Actions 验证真实候选。CI 构建并核验实际 librime 1.13.1／1.17.0；资产名称不能代替运行时证明。

按依赖范围选择验证；文档不跑 Rime，仅改候选测试只跑涉及方案和双内核。共享变更无法界定影响时扩大范围并说明原因；失败只补跑对应任务。发布通过完整功能和性能门禁。

首选用 `cand[1].text`，首页用 `page()`，不能用 `has()` 证明排名。造词测候选，不测末尾空格后的 `commit`。同一 deploy 共享用户词典，学习用例单独部署；缓冲和开关状态只在同一 send 继承。

性能采集冻结源码，使用隔离空用户词典，方案和场景串行，至少 200 轮，不与其他基准或网站构建并行。预算为 P50 < 15 ms、P95 < 25 ms、P99 < 50 ms，各场景和按键位置 P99 < 50 ms，首次最大反馈 < 100 ms；不得放宽、删除离群值或重跑择优。

## 运行与发布

Windows 用户目录读取小狼毫注册表或 `RIME_USER_DIR`。`bun scripts/link.ts link` 建立软链，重新部署即可；只有 iOS iCloud 使用 `sync` 复制。Windows 丢弃输出用 `$null`，禁止 `> NUL`。

代理查询必须走 `snow.prepare` 修正 quality 和 `_end`。init 保存用户词典名，fini 用保存值释放，禁止读取已切换的 `env.engine.schema`；通知连接须断开，C++ 对象置 nil 后回收。新直接上屏使用 `snow.commit_text`，触发键交接用 `snow.handover`；改统计前读 [docs/statistics.md](docs/statistics.md)。

桌面键位图使用 `tools/keymap-helper/` 的 Rust GUI，禁止恢复 WPF；修改后运行 `cargo test`、键位图回归和实际皮肤生成。颜色核心 `scripts/vendor/keymap-link-colors.js` 为上游快照，不手改。

主包五套、extra 六套，full 合并十一套可独立安装，皮肤按元书、同文、超越三个前端分包，鸿蒙方案保持完整专用包；CI 向 fork 的 GitHub/Gitee 发布同一批八个 ZIP，见 [docs/release.md](docs/release.md)。版本只通过 `scripts/version.ts` 修改，沿用上游最新标签。每次推送前执行 `git swap auto`，仅推送 fork 的显式 GitHub/Gitee SSH 地址，验证两端提交一致；未经授权不向上游推送、创建 PR 或发布。

每次发布或补传完整版后，本地固定保留 `output/release-packages/snow-pinyin-full.zip` 一份，须与两端正式附件的 SHA-256 一致；新包核验成功后替换旧包并清理本次临时副本，不保留历史 full 包。CI 发布后也须下载并完成这一步，不能以 CI 工作区或构件留存代替本地文件。
