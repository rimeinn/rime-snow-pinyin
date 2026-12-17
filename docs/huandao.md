# 冰雪鹮道

冰雪鹮道（`snow_huandao`）使用冻结的 `T2126-QAZ7-M15-RP34-ER` 带调 21×26 布局，声调合入第二码，后置只取键道形辅，辅序为 `21/12/42`。[生产配置](../config/snow-huandao-mapping.json)记录十韵组和独立音节码。安装方法见 [README](../README.md)。

![冰雪鹮道键位图](../lua/snow/keymaps/snow_huandao.svg)

## 声韵调

传统单字母声母按本键，例外为 `k→p`、`s→c`；`zh/ch/sh→k/v/s`。`k/p` 共用 P，`s/c` 共用 C。零声母 `a/e/o` 用 `r`，拼音 `w/y` 各用本键，`yu` 用 Y。`y/w` 拼写先还原完整韵母，`j/q/x` 后的 `u` 归入 ü 系。下表用 `v` 表示 ü；`uen/uei/iou` 对应缩写 `un/ui/iu`。

| 韵母组 | 二／三声（上排） | 四声（中排） | 一／轻声（下排） |
| --- | --- | --- | --- |
| a/ia/ua/er/ong/iong | q | a | z |
| ao/iao | w | s | x |
| ang/iang/uang | e | d | c |
| i | r | f | v |
| ou/iou | t | g | b |
| u | y | h | n |
| an/ian/uan/van | u | j | m |
| en/uen/ing/o/io/uo/v | i | k | n |
| e/ie/ve/ei/uei/eng/ueng | o | l | m |
| ai/uai/in/vn | p | h | b |

二、三声共码，一声与轻声共码；共享韵组和声母仍可碰撞，追加形辅筛选。例如 `bing1/bing2/bing3/bing4/bing5` 为 `bn/bi/bi/bk/bn`，`er2/er3/er4` 为 `rq/rq/ra`。独立鼻音与 `ê` 不进入十韵组。

## 标准码、空桶与 ABA 混合入口

复用冰雪鹤道的四码顶、均匀分页、首选后置、学习、缓冲、反查和快捷键。折横撇竖点的物理形辅序为 `aeuio`；源字根表的 `avuio` 通过语义转换。五辅保留 `AEUIO ↔ IEUAO` 和 `42310` 往返关系；主码已有声调，不再追加调辅。

| 字数／路由 | 主码 | 后置形辅 | 最长 |
| --- | --- | --- | --- |
| 单字 | AU | 本字四辅，部件不足时沿用既有补齐规则 | 六码 |
| 标准二字词 | A₁U₁A₂U₂ | 第二字首辅、第一字首辅（21） | 六码 |
| 三字词 | A₁A₂A₃U₃，兼容 AAA | 第一字首辅、第二字首辅（12） | 六码 |
| 四字词 | A₁A₂A₃A₄ | 第四字首辅、第二字首辅（42） | 六码 |
| 五字及以上词 | A₁A₂A₃A₄＋后续大写声母 | 倒数第二字首辅、末字首辅（PL） | N+2 码 |
| 声声空桶二字词 | A₁A₂ | 反序逐字两辅（1122） | 六码 |
| ABA 二字词 | 首字两码＋次字声母 | 第四码并入标准 AUAU，随后按 21 补辅 | 六码 |
| ABAU 三字词（SBSB） | 首字声母＋次字首辅＋末字声母＋首字首辅 | 次字次辅、末字首辅（总序 2123） | 六码 |
| ABAU 四字词（SBSS） | 首字声母＋次字首辅＋后两字声母 | 首字首辅、末字首辅（总序 214） | 六码 |

ABA 中间键是五辅键，ABAU 的第四键依声母／辅键分流；它与标准二字词、三字词原生路由合流。SBS 的形辅序是独立入口合同，标准四字辅序改成 42 不改变 SBS 的 214。不存在 21×21 专用的声辅字、声辅辅词分配；详见 [SBS](sbs.md)。

声声入口只回收无完整单字音节的双拼桶，且第二键必须是声母键。`bd` 已有单字音节，不能继续沿用旧版「不到」空桶示例。当前「不管」为 `bg/bge/bgeu/bgeuu/bgeuue`：先取「不」的 `eu`，再取「管」的 `ue`。标准二字词辅序改为 12 时，声声反序相应变为 2211。29 个空桶均为声声桶，没有辅键第二码空桶，因此共用的 `AAA+B` 回收机制保留，但当前布局没有可触发桶。

| 目标 | 当前合法输入示例 |
| --- | --- |
| 冰 | bn、bno、bnoe、bnoea |
| 冰雪 | bnxo、bnxoe、bnxoeo |
| 输入法 | srf、srfq、srfqe、srfqeu；SBS 为 suf/sufe/sufeo/sufeoa |
| 人工智能 | rgkn、rgkna、rgknae；SBS 为 rekn/rekni/reknia |
| 学校（二字 ABA） | xox；标准码 xoxs，补辅按 21 |

这些是合法路径，补辅存在首选后置，不承诺所有前缀都以目标为首选。六码后输入新声母会顶出当前完整首选并重放新键；退格逐码恢复。

## 固顶、字母数字与连接

各级单字按通用白名单、冰雪四拼偏好和当前读音权重重新分配，不照搬旧物理码。三级单字取当前两码主码加第一形辅，低频桶不强填，详见[固顶原则](fixed-candidates.md)。一简单字在较长单字路径让位；简词在其他短码／声声空桶补辅路径让位，标准四码二字词及补辅保留。

SS、SSB、SSBB、SBS 与大小写连接的短词归属联合分配，所有已分配短词只拥有一个入口；[归属表](../lua/snow/shortcut_owners/snow_huandao.txt)当前共 3610 项，其中连接类 3115、SS 23、SSB 75、SSBB 23、SBS 374。归属唯一指短码分工，不删去标准码及自然词典候选。

26 个[字母桶](../config/snow-huandao-letter-buckets.json)均占用已有单字音节，保留汉字首选、大写第 2、小写第 3，不占声声空桶；例如 `bc` 为 B/b。数字别名跟随当前最短固顶或首辅码，保留汉字优先级，见[数字配置](../config/shenyun-21x26-number-codes.json)的 `tonedShapeCode`。

大写后置连接按当前声母重新分工，例如 `bS` →「不时」，`yW` →「因为」，`mG` →「每个」，`rdW` →「让我」。`[` 独立于声母映射，仍以「是」优先、「上」为后桶，只接受单字核心；`b[`、`bh[` →「不是」。单字 `]` 重复当前字，多字、多音节的 `[`／`]` 仍分别取首字／末字。前缀后置、逐步加辅、退格和顶屏继续复用统一连接机制。大写长词为 `pxfkG` →「科学发展观」、`khrmGHG` →「中华人民共和国」；`<`／`>` 的范围与词长优先级见[四主码词长直选](word-length-selection.md)。

## 重建与安装

新用户固顶库为 `snow_huandao_qaz7_m15_rp34_er`，原有用户库保留。

在仓库根目录依次运行以下定向命令；`--check` 校验不写入。连接索引须先于固顶／归属生成；共享产物只更新鹮道部分。

```powershell
bun scripts/generate-huandao.ts
bun scripts/generate-letter-buckets.ts --huandao
bun scripts/generate-connectors.ts --schema=snow_huandao
bun scripts/align-fixed-with-sipin.ts --schema=snow_huandao
bun scripts/generate-shortcut-owners.ts --schema=snow_huandao
bun scripts/generate-append-shi.ts --schema=snow_huandao
bun scripts/generate-shenyun-hints.ts
bun scripts/generate-keymaps.ts --schema=snow_huandao
bun scripts/check-pinyin-dict.ts
```

在方案列表启用冰雪鹮道后重新部署，应生成 `build/snow_huandao.schema.yaml` 和 `build/snow_huandao.prism.bin`。方案菜单输入 `dthd` 切换，空输入中文模式按 `e` 显示图；反查、`;`／`/` 追加「的／了」和移动端入口沿用现有约定。

真实候选仅在 GitHub Actions 的 librime 1.13.1／1.17.0 下验证，本机不运行 Mira。
