runtime:
    bun scripts/prepare-runtime-assets.ts

package:
    bun scripts/package-release.ts

# 五套 21×21 单字 [ 静态连接的读音、形辅与系统词索引。
brackets *args:
    bun scripts/generate-brackets.ts {{args}}

# 五套 21×21 声笔字、去重简词及字表；--check 只校验。
shengbi *args:
    bun scripts/align-fixed-with-sipin.ts {{args}}
    bun scripts/generate-brackets.ts {{args}}
    bun scripts/generate-liandao-shortcut-owners.ts {{args}}
    bun scripts/generate-shengbi-doc.ts {{args}}
    bun scripts/generate-easy-shortcuts.ts {{args}}

# 冰雪莲道带调布局及依赖产物；定向固顶不写其他方案。
liandao *args:
    bun scripts/generate-liandao-mapping.ts {{args}}
    bun scripts/generate-jiandao-toned.ts {{args}}
    bun scripts/align-fixed-with-sipin.ts --schema=snow_liandao {{args}}
    bun scripts/generate-brackets.ts --schema=snow_liandao {{args}}
    bun scripts/generate-liandao-shortcut-owners.ts {{args}}
    bun scripts/generate-append-shi.ts --schema=snow_liandao {{args}}
    bun scripts/generate-easy-shortcuts.ts {{args}}
    bun scripts/generate-shengbi-doc.ts {{args}}
    bun scripts/generate-keymaps.ts {{args}}
    bun scripts/audit-fixed-vocabulary.ts {{args}}

# 21×26 非标准二字词首选统一分配；--check 验证全部产物。
connector-shortcuts *args:
    bun scripts/align-fixed-with-sipin.ts {{args}}
    bun scripts/generate-brackets.ts {{args}}
    bun scripts/generate-shortcut-owners.ts {{args}}
    bun scripts/generate-liandao-shortcut-owners.ts {{args}}
    bun scripts/generate-easy-shortcuts.ts {{args}}
    bun scripts/generate-shenyun-hints.ts {{args}}

# 八套双拼固顶先筛通用字词，再按本地编码补位并同步派生产物。
general-fixed *args:
    bun scripts/generate-neutral-readings.ts {{args}}
    bun scripts/generate-append-shi.ts {{args}}
    bun scripts/generate-connectors.ts {{args}}
    bun scripts/align-fixed-with-sipin.ts {{args}}
    bun scripts/生成三拼简词.ts {{args}}
    bun scripts/generate-brackets.ts {{args}}
    bun scripts/generate-shortcut-owners.ts {{args}}
    bun scripts/generate-liandao-shortcut-owners.ts {{args}}
    bun scripts/generate-easy-shortcuts.ts {{args}}
    bun scripts/generate-shenyun-hints.ts {{args}}
    bun scripts/generate-shengbi-doc.ts {{args}}
    bun scripts/audit-fixed-vocabulary.ts {{args}}

# 重建或检查十一套桌面快捷键表
desktop-shortcuts *ARGS:
    bun scripts/generate-desktop-shortcuts.ts {{ARGS}}
