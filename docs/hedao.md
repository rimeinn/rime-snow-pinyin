# 冰雪鹤道与冰雪鹤拼

采用冻结的无调 21×26 `FINAL_M2_D2_CGX` 布局，安装方法见 [README](../README.md)。

![冰雪鹤道](../lua/snow/keymaps/snow_hedao.svg)

![冰雪鹤拼](../lua/snow/keymaps/snow_hepin.svg)

两套方案支持四声母长词补全、以大写声母显式续写第五字及以后，以及四主码阶段的 `<`／`>` 词长直选；操作和触发边界见[四主码词长直选](word-length-selection.md)。

两套方案与冰雪鹮道共用 [SBS 声辅声混合入口](sbs.md)：二字词可在「声₁韵₁声₂」三码选词，三字词新增 `2123` 辅序、四字词新增 `214` 辅序，均可继续补至六码；标准入口的原辅序保持独立。

活动映射见[生产配置](../config/shenyun-21x26-mapping.json)，冻结的 399 音节原码表及来源摘要见[冻结来源](shenyun-final-m2-d2-cgx-source.json)，扩展读音见[完整映射](shenyun-final-m2-d2-cgx-mapping.json)。来源摘要包含来源提交、配置 SHA-256、HTML SHA-256 和原始码表摘要，CI 不需要访问本机 HTML。

声母 `q→F`、`x→Y`（普通声母 `s` 回归 `S` 键，`D=2`），翘舌声母 `zh→Q`、`ch→X`、`sh→V`；零声母载体为 `A/E/O→J`、`W→Y`、`Y/YU→W`。韵母使用完整 26 键（保持原 9 个韵母配对不拆，`V=2`），详见配置和下方键位图。五辅保持形义序「折横撇竖点」`AEUIO`、声调序「一二三四轻」`IEUAO`，满足 `42310` 语义往返不变量。

冰雪鹤道继续使用键道形辅，二／三／四字词辅序为 `12/12/24`；冰雪鹤拼继续使用声调与笔画，词语调辅序更新为 CKT 6.1 v7 稳健最优 `21/12/21`；五字及以上显式长词统一按末两字 `PL`（倒数第二字、末字）追加最多两辅。声声空桶按二字词标准辅序的反序逐字取两辅至六码（鹤道 `21` 反序取形辅 `2211`、鹤拼 `12` 反序取调笔 `1122`，显示时字位下标紧跟各待补字母）；鹤道单字最多四辅，鹤拼单字可在声调后继续追加完整笔画；四码顶、缓冲、学习、反查、大写与 `]` 连字、统一二字简码分工（各路径交集为空）沿用当前实现。两个固定编码用户词典隔离为 `snow_shenyun_shape_final_m2_d2_cgx`、`snow_shenyun_tone_final_m2_d2_cgx`；公共拼音学习仍使用 `snow_pinyin`。

三级形辅单字按本方案实际音码与第一形辅分桶，先保留较短单字入口，再以当前读音常用度和有限的广泛搭配偏好选字。现行布局独立选择，低频桶不强填；撤销固顶不删除词典候选。具体门槛、去重及验证见[单字固顶选字原则](fixed-candidates.md)。

运行 `bun scripts/generate-letter-buckets.ts --check` 核对字母桶，`bun run --cwd scripts test:corpus` 验证静态合同；候选索引由 `bun scripts/prepare-runtime-assets.ts` 生成。真实候选仅在 GitHub Actions 验证，本机不运行 Mira。
