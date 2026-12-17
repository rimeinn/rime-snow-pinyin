# 鸿蒙超越皮肤

`snow-pinyin-skins-chaoyue.zip` 是七款鸿蒙原生主题的合集。解压后，每份 `snow_*.zip` 都是一款独立主题，在超越输入法的「主题」导入入口安装后选择使用。方案使用独立的 `snow-pinyin-chaoyue.zip`，两者分别导入。

## 布局与查图

七款布局为俏皮可爱・七色、俏皮可爱・七色・无刻、直列 35 键、直列 35 键・无刻、键道 35 键、键道 35 键・无刻、直列 45 键，与元书、同文共用 `scripts/skin/catalog.ts`、`layouts.ts` 和 `palette.ts`。亮暗配色由系统主题选择，无刻仅隐藏输入按键文字，保留底部导航。

各款底部均有设置、编辑、中文、ABC、键位图和收起。点击「键位图」进入共用九宫格，点击卡片显示对应键位图；点击大图回九宫格，下滑依次查看大写键详情页、返回完整图，上滑或点「中文」返回主键盘。九宫格顺序与元书、同文保持一致，不占用字母 `e`／`v` 的单击动作。

输入字母及 `; / [ ] < >` 等功能符号向 Rime 发送按键；上滑字母发送大写按键，中英和简繁开关使用超越的 `rime.switches` 命令。独立英文键盘的标点和显式换行可以直接上屏，与中文顶功按键分别处理。

## 生成与检查

```powershell
bun scripts/generate-skins.ts output/skins --backend chaoyue
bun test ./scripts/fixed-corpus/test/chaoyue-skins.test.ts
bun run --cwd scripts typecheck
```

默认 `--backend all` 同时输出元书、同文、超越三个目录。单独生成鸿蒙时，指定目录直接包含七份独立 ZIP、主题展开目录、合集 ZIP 和设计预览页 `preview.html`。全部产物写入忽略的输出目录，不进入 Git。

每份独立 ZIP 只有一个与主题 ID 同名的根目录，内含 `info.yaml`、`theme.yaml`、`res/`；34 张运行图片包含九张完整键位图、七张大写键详情图和九宫格的亮暗封面，另有两张主键盘设计预览。各款独立携带图片，不依赖另一款冰雪主题。合集只汇总七份独立 ZIP 和使用说明，发布附件名称固定为 `snow-pinyin-skins-chaoyue.zip`。

原生后端位于 `scripts/skin/chaoyue.ts`，接口依据 [超越官方主题](https://github.com/Beyond-Input-Method/space/tree/04d95778f57efa0124742412c4022f8014ff2652/themes)。主题通过原生 `style`、`preset_styles`、`preset_color_schemes`、`specified_name`、`preset_keys` 和 `preset_keyboards` 定义；字体和候选栏复用超越自带 `themes/public/`，不带同文的 `trime:/` 引用或 Android 工具栏。图片使用主题自身的 `res/`，输入动作与键盘切页逐项校验。

测试逐款真实生成七份 ZIP，再从合集回读它们，检查注册信息、文件路径、全部键盘与动作引用、行宽、亮暗配色、图片完整性、九宫格及返回路径，并拒绝缺图、失效跳转、错误前端动作和路径越界。CI 在 Windows、macOS 和 Linux 执行同样的生成与检查，上传主题及预览构件。

## 真机验收

设计预览来自生成的主题配置，不等同于超越应用的实际截图。目前尚待真机确认：

1. 七款主题都能导入、选择，横竖屏与系统亮暗切换正常，无刻版只隐藏输入键面。
2. 九宫格封面与九张图都能显示，卡片、大图、下滑详情、上滑和「中文」返回路径可用，图片无拉伸或裁切问题。
3. 字母单击、小写／大写、上下滑动、中英切换和编辑操作正确；`e`／`v` 不触发切页。
4. 中文 `; / [ ] < >` 交给 Rime 处理，分别核对追加、连接与词长选择，不应直接输出这些符号代替对应输入功能。

真机反馈应记录超越版本、主题名、方案名和复现操作。修改前端动作或图片配置后重新验证七款，不调整方案本身的映射或词频来补偿界面问题。
