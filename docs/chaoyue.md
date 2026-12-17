# 鸿蒙超越输入法安装包

超越输入法通过 ZIP 导入一组 Rime 方案。本仓库的正式附件 `snow-pinyin-chaoyue.zip` 在 ZIP 根目录加入 `info.yaml` 和 `default.yaml`；十一套正式方案全部列入 `schema_list`，反查、简拼和拆分等依赖只随包携带。它使用当前仓库的方案、Lua 和词典，并额外携带同轮编译的五份词库表，保证分包加载兜底。群友已确认此前相同打包方式的包在鸿蒙超越输入法上通过真机验证；每次发布会从当前提交重新构建，并完成下述双内核及交叉内核检查。

## 生成与导入

在仓库根目录运行：

```powershell
git submodule update --init deps/rime-radical-pinyin
bun install --cwd scripts --frozen-lockfile
bun scripts/package-chaoyue.ts
```

默认写入 `output/snow-pinyin-chaoyue.zip`，可传入其他输出路径。脚本只打包受 Git 跟踪的资源和部件反查依赖，排除本机用户词典、缓存、自定义补丁和桌面键位图 helper。打包前、压缩后分别检查注册文件、正式方案名单、方案依赖、词典分包和外部 YAML 引用；缺文件时中止。

把 ZIP 传到鸿蒙设备，在超越输入法的方案导入入口选择整个 ZIP，选择「冰雪拼音」家族并重新部署，再选择需要的方案。不要给 ZIP 再套一层目录，也不要按主题包导入。内置 `themes/default` 由超越提供；七款冰雪主题另行下载 `snow-pinyin-skins-chaoyue.zip`，通过「主题」入口导入，见[皮肤说明](chaoyue-skins.md)。冰雪一拼仍需要并击键盘支持，普通触屏键盘不能因此获得并击能力。

`info.yaml` 版本读取唯一版本来源 `lua/snow/snow.lua`。`default.yaml` 模板位于 `config/chaoyue/default.yaml`，当前 `config_version` 为 `2026-12-11-3`，高于本次记录中的旧手工包 `2026-12-11-2` 及官方共享文件 `2025-02-24`。以后更改全局配置时同步提高该配置版本；它不替代方案发布版本。正式方案名单复用 `scripts/ci-scope.ts`，原生选单热键复用 `snow_schema_menu_default_patch.yaml`。

这些注册文件只进入专用包，不应复制到桌面通用包或仓库根目录覆盖用户的全局配置。上述命令生成结构检查用的源码包，不含预编译表。正式 Release 使用云端验证工作流产生的预编译包，不能用源码包替代。

## 适配依据与验证边界

2026-12-11 的用户修复记录报告：超越输入法 5.5.5 中，补注册文件且去除 ZIP 外层目录后可以出候选，Lua 原样保留。该记录的文件名为 `2026-12-11-冰雪拼音接入超越输入法-修复全过程.md`。但用户随后确认候选行为仍然错误：冰雪莲道 `pwm` 无候选，`lrxg` 首选「乱洗」而不是「练习」。因此该记录只能作为导入线索，不能作为兼容成功的证据；当前 ZIP 根目录结构也仍需按具体版本和导入入口复核。

超越的[官方资源仓库](https://github.com/Beyond-Input-Method/space)说明了家族目录和 `info.yaml`，其 [bim-pinyin/default.yaml](https://github.com/Beyond-Input-Method/space/blob/04d95778f57efa0124742412c4022f8014ff2652/schemas/bim-pinyin/default.yaml)标注了共享配置的版本优先级，[info.yaml](https://github.com/Beyond-Input-Method/space/blob/04d95778f57efa0124742412c4022f8014ff2652/schemas/bim-pinyin/info.yaml)给出了 `use_theme` 格式。官方 README 中也有外层目录的导入示例，与本次真机记录不一致；本包优先复现本次已成功的结构。

本仓库的打包检查验证文件与依赖完整性，纯 Lua 测试验证运行时代码，GitHub Actions 的双内核 Mira 验证候选行为。这些不能替代新包在鸿蒙超越上的真机导入与逐方案输入验证。若出现「有家族名称但只出英文」，先核对实际导入层级、方案是否启用及部署日志，再排查 Lua。

## 词库缺失的独立对照

冻结布局确实把 `lian4` 和 `luan4` 都映射为 `lr`，把 `xi2` 和 `xi3` 都映射为 `xg`，基础词库中有高频的「练习」。`pwm` 是物理声母 ch/w/m 的三字简拼，基础词库中有「崇文门」。这些编码必须由现行布局推导，不能改映射来迁就手机上的错误候选。

[librime 1.13.1 的分包编译实现](https://github.com/rime/librime/blob/1.13.1/src/rime/dict/dict_compiler.cc)在分包缺失或编译失败后仍可能返回主词典编译成功；[运行时加载](https://github.com/rime/librime/blob/1.13.1/src/rime/dict/dictionary.cc)也将分包视为可选。这解释了为何「部署成功」与「只有单字拼出来的词」可以同时出现，但尚不能单凭症状认定设备上的具体失败环节。

`spec/snow_liandao.test.yaml` 的 `mobile_word_packs` 检查正常词库中的上述两例，`mobile_missing_word_packs` 禁用分包，检验能否重现用户报告。两者各用独立部署和空用户词典，仅由 Actions 运行。

手动运行「超越输入法词库打包验证」工作流会在两个固定内核下分别验证源码、实际 ZIP 回读，以及分包源文件未被前端部署时的预编译表兜底。它生成 `snow-pinyin-chaoyue-prebuilt.zip`：只额外携带同一轮部署产生的五份 `build/snow_pinyin*.table.bin`，逐字节核对原有方案、Lua、词典和配置未被改写；不合并词库，不调整词频，不替换布局、翻译器或过滤器。包、日志及指纹保存在 Actions artifact；发布工作流将 librime 1.13.1 构件中的同一个 ZIP 原样重命名为 `snow-pinyin-chaoyue.zip`，待全部发布门禁通过后上传。

## 2026-12-11 云端验证结果

[莲道双内核对照](https://github.com/ChenZhu-Xie/rime-snow-pinyin/actions/runs/48795062577)已通过：两版内核加载正常词库时 `lrxg` 首选「练习」、`pwm` 含「崇文门」；仅禁用分包后，分别变成首选「乱洗」及无候选，完整复现用户报告的两种症状。因此优先排查词库分包部署与加载；设备上的具体失败环节仍须真机确认，不能推断是布局变化或盲目替换编码。

[实际压缩包及交叉内核验证](https://github.com/ChenZhu-Xie/rime-snow-pinyin/actions/runs/48796551409)的 `chaoyue-1.13.1` 构件包含当前推荐试装包：从提交 `9cd9889e0a255412ca907c0d716b1179c75f9479` 构建，241 个文件、67,076,690 字节，SHA-256 为 `a0f7eddd341d3ed08d5e753b435f8f44de0dea577fe0afd2fcf073fc86b40695`。同一个包在 librime 1.13.1 与 1.17.0 中通过正常源码及缺少分包源文件的两组候选验证。构件中的 `verification.json` 另记录五份表的独立哈希；它们与方案主词典必须来自同一轮编译，不要跨包混搭。

真机验收先选「冰雪莲道」，依次检查 `lrxg` 的首选和 `pwm` 的候选。若仍异常，保留这两条实际预编辑、首页候选及部署日志，再核对五个 `snow_pinyin*.table.bin` 是否出现在实际运行目录中；不要因能显示家族名称或能出单字而判定成功。用户已于 2026-12-12 反馈群友真机验证通过；正式发布沿用这一携带预编译词库表的方式。云端 `verification.json` 只记录自动验证证据，真机反馈单独记录于此。
