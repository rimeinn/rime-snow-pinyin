<!-- 由 bun scripts/generate-gitee-readme.ts 从 README.md 生成，请修改源文件。 -->

# 冰雪拼音

> 优雅、高效、个性化的中文输入体验

冰雪拼音是一系列基于 [Rime](https://rime.im) 的中文输入方案，涵盖音码、音形码和形码，通过顶功、并击和个性化词频提升输入效率。

[使用文档](https://input.tansongchen.com) · [方案总览](https://input.tansongchen.com/snow) · [下载最新版](https://gitee.com/xie-chenzhu/rime-snow-pinyin/releases/latest) · [QQ 群](https://qm.qq.com/q/vI6avK1YT6)

## 输入方案

本仓库提供以下五个主方案，以及树状标注的六个番外方案，点击名称查看教程：

| 方案 | 特点 | schema_id |
| --- | --- | --- |
| 🍀 [冰雪四拼](https://input.tansongchen.com/snow4/) | 音码、主打词组、二三四码顶 | [`snow_sipin`](https://github.com/ChenZhu-Xie/rime-snow-pinyin/blob/send/snow_sipin.schema.yaml) |
| 🔱 [冰雪三拼](https://input.tansongchen.com/snow3/) | 音码、主打词组、(二)三四码顶 | [`snow_sanpin`](https://github.com/ChenZhu-Xie/rime-snow-pinyin/blob/send/snow_sanpin.schema.yaml) |
| &#x2004;├─ 🌺 [冰雪兰拼](https://input.tansongchen.com/snow-lanpin/) | 重新设计双拼、没有飞键的三拼 | [`snow_lanpin`](https://github.com/ChenZhu-Xie/rime-snow-pinyin/blob/send/snow_lanpin.schema.yaml) |
| &#x2004;└─ 🪽 [冰雪鹤拼](https://input.tansongchen.com/snow-hepin/) | 二码无调、三码带调音节无重的兰拼 | [`snow_hepin`](https://github.com/ChenZhu-Xie/rime-snow-pinyin/blob/send/snow_hepin.schema.yaml) |
| 🤝 [冰雪一拼](https://input.tansongchen.com/snow1/) | 音形码、字词均衡、一码顶、并击 | [`snow_yipin`](https://github.com/ChenZhu-Xie/rime-snow-pinyin/blob/send/snow_yipin.schema.yaml) |
| 🎹 [冰雪键道](https://input.tansongchen.com/snow-jiandao/) | 音形码、字词均衡、(二)三四码顶 | [`snow_jiandao`](https://github.com/ChenZhu-Xie/rime-snow-pinyin/blob/send/snow_jiandao.schema.yaml) |
| &#x2004;├─ 🌺 [冰雪兰道](https://input.tansongchen.com/snow-landao/) | 相同兰拼布局、没有飞键的键道 | [`snow_landao`](https://github.com/ChenZhu-Xie/rime-snow-pinyin/blob/send/snow_landao.schema.yaml) |
| &#x2004;│　  └─ 🎵 [冰雪莲道](https://input.tansongchen.com/snow-liandao/) | 共用兰道声母布局、韵组带调的兰道 | [`snow_liandao`](https://github.com/ChenZhu-Xie/rime-snow-pinyin/blob/send/snow_liandao.schema.yaml) |
| &#x2004;└─ 🪽 [冰雪鹤道](https://input.tansongchen.com/snow-hedao/) | 相同鹤拼布局、399 音节无重的兰道 | [`snow_hedao`](https://github.com/ChenZhu-Xie/rime-snow-pinyin/blob/send/snow_hedao.schema.yaml) |
| &#x2004;&#x2002;&#x2009;&#x3000;&#x2009;&#x200A;└─ 🎵 [冰雪鹮道](https://input.tansongchen.com/snow-huandao/) | 带调双拼的鹤道，最低记忆量 | [`snow_huandao`](https://github.com/ChenZhu-Xie/rime-snow-pinyin/blob/send/snow_huandao.schema.yaml) |
| 🎐 [冰雪清韵](https://input.tansongchen.com/snow-qingyun/) | 形码、主打单字、前缀码 | [`snow_qingyun`](https://github.com/ChenZhu-Xie/rime-snow-pinyin/blob/send/snow_qingyun.schema.yaml) |

> [!NOTE]
> 🌺 标记兰系，🪽 标记鹤系，🎵 表示声调合入双拼第二码。
>
> - 🪽 冰雪鹤拼是[廿六双拼](https://github.com/arsenali/rime-triple-pinyin-lishi26)的顶功版。
> - 🪽 冰雪鹤道是[声笔小鹤](https://sbxlm.github.io/sbxh/)的加强版。
> - 🎵 冰雪鹮道是 21×26 尺寸的[冰雪二拼](https://input.tansongchen.com/snow2/)。

## 下载安装

1. 安装所在平台的 Rime 前端，例如 Windows 小狼毫、macOS 或 Linux 小企鹅、iOS 或 Android 元书、Android 同文、HarmonyOS 超越输入法；下载入口见[使用文档](https://input.tansongchen.com/#下载安装)。
2. 从[发布页面](https://gitee.com/xie-chenzhu/rime-snow-pinyin/releases/latest)下载 `snow-pinyin.zip`，解压到 Rime 用户文件夹，使 `snow_*.schema.yaml` 和 `lua/snow/` 直接位于其中。
3. 在 `default.custom.yaml` 的 `patch/schema_list` 中加入所需方案，执行「重新部署」，再从方案选单中选择。

例如，启用冰雪四拼和冰雪三拼：

```yaml
patch:
  schema_list:
    - schema: snow_sipin
    - schema: snow_sanpin
```

已有配置时，将设置合并到同一个 `patch` 下，并保留原来需要的方案。首次部署需等待大词库编译完成。

番外方案可从[本仓库发布页面](https://gitee.com/xie-chenzhu/rime-snow-pinyin/releases/latest)下载 `snow-pinyin-full.zip`，一次安装全部十一套方案；元书用户直接下载或导入这一份 ZIP，选择导入后的方案目录，再启用所需方案并重新部署。完整版已包含公共词典和运行库，无需另装主包或 extra。

已有同一轮发布主包的用户，也可将 `snow-pinyin-extra.zip` 解压合并到主包所在的用户文件夹，并把所需的 `schema_id` 加入上述列表后重新部署。extra 不能单独安装；元书分别下载或导入两个 ZIP 时，不应假定它们会自动合并到同一目录。仅安装主包即可使用原有五套方案。手机皮肤共用，无需另装番外皮肤包。

冰雪四拼、冰雪三拼和冰雪键道可用 `u` 引导部件全拼反查，例如输入 `uwangyan` 查「琰」（王＋炎），候选旁显示 `yan3`；冰雪清韵用反引号引导，例如 `` `wangyan ``。此入口同时保留原有笔画反查，冰雪清韵还可查拼音。部件词库来自 [rime-radical-pinyin](https://github.com/mirtlecn/rime-radical-pinyin)，发布包已包含所需文件。

> [!TIP]
> **桌面端先记住 `Ctrl+F`：随时查看当前方案的快捷键总表。** 中文模式下，输入过程中也能查看，再按一次隐藏；macOS 使用 Control（⌃）。全部十一套方案支持，须安装桌面 helper，详见[快捷键表](docs/desktop-shortcuts.md)。各方案的大写连字与结构略码列在 `e`／`v` [键位图](docs/keymaps.md)底部两行说明下方。

## 手机皮肤

三个前端的皮肤包各含七组布局、亮暗配色、键位图九宫格、九张完整键位图及大写键详情页，从同一发布页面下载：

| 前端 | 下载文件 | 使用方式 |
| --- | --- | --- |
| 同文（Android） | `snow-pinyin-skins-trime.zip` | 将所需 `.trime.yaml` 放入 Rime 用户文件夹，重新部署并选择主题 |
| 元书（iOS、Android） | `snow-pinyin-skins-hamster.zip` | 两个平台使用同一皮肤包，导入所需 `.cskin` 并启用 |
| 超越（HarmonyOS） | `snow-pinyin-skins-chaoyue.zip` | 解压合集，在超越的「主题」入口导入并选择其中一款独立主题 ZIP，见[皮肤说明](https://input.tansongchen.com/#手机皮肤) |

皮肤与输入方案需分别安装，布局应与方案匹配；这些触屏布局未提供冰雪一拼专用的并击键盘。布局预览、选择与导入说明见[手机皮肤](https://input.tansongchen.com/#手机皮肤)。

## 更新与个性化

更新前备份用户文件夹并执行 Rime 同步，再用新版方案包覆盖并重新部署。个人设置写入 `*.custom.yaml`，避免直接修改随安装包分发的文件；配置和自建词库需另行备份。

常见问题、补丁配置和数据同步见[使用文档](https://input.tansongchen.com/)。

辅助工具源码与入口见[工具说明](docs/tools.md)，包含最优切分、赛文与单字评测、语料采集、码表导出及实验工具；评测数据与生成产物单独提供。
