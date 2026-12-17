import type {
	BenchmarkLanguage,
	BenchmarkRow,
} from "./current-layout-benchmark";

// 每个指标有自己的注释入口；版本和倍率只在定义确实相同时共享措辞。
const definitions: Record<string, readonly [string, string, string]> = {
	"M-R2": [
		"无调 M-R2 逐项计入非原键声韵映射和额外路由规则；带调显示 M-T1「压缩规则下限／保守关联上界」，不是分数比值。两种账本不同，带调值不参与本行奖牌；均不是实测学习时间。",
		"Untoned M-R2 counts non-home mappings and extra routing rules. Toned M-T1 shows a compressed-rule lower count / conservative association upper count, not a ratio. Different ledgers: toned values do not compete here. Neither measures learning time.",
		"無調 M-R2 逐項計入非原鍵聲韻映射和額外路由規則；帶調顯示 M-T1「壓縮規則下限／保守關聯上界」，不是分數比值。兩種帳本不同，帶調值不參與本行獎牌；均不是實測學習時間。",
	],
	initialDisorderAIDV: [
		"D 计 18 个传统单字母声母的原键偏移；I 在 D 外加入 W/Y，A 再加入 A/E/O 零声母载体；V 计 a/e/i/o/u 五类基础韵母的偏移。保留原键但另加飞键也算偏移；带调 V 在任一合法声调偏移即计一次。只按 D+V 排名，A/I 为诊断。",
		"D counts displaced traditional single-letter initials (18); I adds W/Y and A adds A/E/O carriers. V counts displaced a/e/i/o/u categories. Extra contextual keys also count as displacement; toned V counts any legal tone displacement once. Awards use D+V only; A/I are diagnostic.",
		"D 計 18 個傳統單字母聲母的原鍵偏移；I 在 D 外加入 W/Y，A 再加入 A/E/O 零聲母載體；V 計 a/e/i/o/u 五類基礎韻母的偏移。保留原鍵但另加飛鍵也算偏移；帶調 V 在任一合法聲調偏移即計一次。只按 D+V 排名，A/I 為診斷。",
	],
	flyingKeyComponents: [
		"依次为声母、零声母组、韵母中需要按上下文切换物理键的成分数，按三项之和判优；不是击键次数或飞键频率。",
		"Counts of initials / zero-initial groups / finals requiring context-dependent physical keys. Rank by their sum, not keystrokes or usage frequency.",
		"依次為聲母、零聲母組、韻母中需要按上下文切換物理鍵的成分數，按三項之和判優；不是擊鍵次數或飛鍵頻率。",
	],
	logicAuditFA1: [
		"按四种拆分模板分组，统计组内最常见物理键所覆盖的频率比例；100 表示该审计模板下完全一致。带调把韵部条件化为「韵部＋声调」；高分不等于易学程度或速度。",
		"Frequency-weighted dominant-key consistency over four decomposition templates; 100 is full consistency under these templates. Toned variants condition rhymes on tone. This is not learning difficulty or speed.",
		"按四種拆分模板分組，統計組內最常見物理鍵所覆蓋的頻率比例；100 表示該稽核模板下完全一致。帶調把韻部條件化為「韻部＋聲調」；高分不等於易學程度或速度。",
	],
	logicUniformityLUv1r: [
		"规则一致性综合分：55% 因子一致、30% 韵部规则支持、15% 声类规则性，满分 100。带调沿用模板及权重并条件化韵部；不是键频均匀度。",
		"Rule-consistency score: 55% factor consistency, 30% rhyme-rule support and 15% onset regularity, out of 100. Toned variants retain templates and weights with tone-conditioned rhymes. Not key-load uniformity.",
		"規則一致性綜合分：55% 因子一致、30% 韻部規則支持、15% 聲類規則性，滿分 100。帶調沿用模板及權重並條件化韻部；不是鍵頻均勻度。",
	],
	common399UniqueCodes: [
		"原称「唯一码」的 U 实为不同的已占用两键码位数，不是无碰撞音节数。比例为 U÷音节数：无调除以 399，带调除以 1407。仅在相同音节域内按比例越高越好；带调与无调不互评奖牌，避免把 515/1407 判成胜过 399/399。",
		"U (formerly unique codes) counts occupied distinct two-key buckets, not collision-free syllables. Rate = U / inventory size: 399 untoned, 1407 toned. Higher rate is better within the same inventory only; toned and untoned values do not compete. 515/1407 must not beat 399/399.",
		"原稱「唯一碼」的 U 實為不同的已占用兩鍵碼位數，不是無碰撞音節數。比例為 U÷音節數：無調除以 399，帶調除以 1407。僅在相同音節域內按比例越高越好；帶調與無調不互評獎牌，避免把 515/1407 判成勝過 399/399。",
	],
	common399CollisionBuckets: [
		"包含至少两个音节的两键码桶数量。同一音节域内越少越好；各桶大小不同，桶数不能替代受影响音节数。带调与无调音节域不同，不互评奖牌。",
		"Number of two-key buckets containing at least two syllables. Lower within the same inventory; bucket sizes vary, so this is not the affected-syllable count. No toned/untoned awards across inventories.",
		"包含至少兩個音節的兩鍵碼桶數量。同一音節域內越少越好；各桶大小不同，桶數不能替代受影響音節數。帶調與無調音節域不同，不互評獎牌。",
	],
	common399AffectedSyllables: [
		"所有重码桶内的音节总数及其占音节域的比例，包含各桶首选；不是「多出来的重码数」N−U。分母无调为 399、带调为 1407，只在相同音节域内判优，不跨域颁奖。",
		"Total syllables in collision buckets, including each bucket's first choice, and their inventory share. Not collision excess N−U. Denominator: 399 untoned, 1407 toned. Awards stay within the same inventory.",
		"所有重碼桶內的音節總數及其占音節域的比例，包含各桶首選；不是「多出來的重碼數」N−U。分母無調為 399、帶調為 1407，只在相同音節域內判優，不跨域頒獎。",
	],
	s2FrequencyWeightedMiss: [
		"S2 为裸两键音节轨；miss 为按冻结音节频率加权、目标不在该桶首选的质量占比。带调按同一无调音节的声调频率拆分权重；不是重码桶占比，也不是实际打字错误率。",
		"S2 is the bare two-key syllable track. Miss is frozen frequency mass not ranked first in its bucket. Toned variants split each untoned syllable's weight by tone frequency. Not collision-bucket share or human error rate.",
		"S2 為裸兩鍵音節軌；miss 為按凍結音節頻率加權、目標不在該桶首選的質量占比。帶調按同一無調音節的聲調頻率拆分權重；不是重碼桶占比，也不是實際打字錯誤率。",
	],
	s2CompletionMeanKeys: [
		"为消除音节桶重码，桶内所有音节（含首选）统一追加等宽五进制编号后缀，再按音节频率平均码长；后缀使用各方案五键枚举，不是实际形辅或重复加调。",
		"Mean code length after appending equal-width base-five enumeration suffixes to every syllable in a colliding bucket, including its first choice. Frequency-weighted; uses each layout's five-key enumeration, not real shape auxiliaries or a repeated tone.",
		"為消除音節桶重碼，桶內所有音節（含首選）統一追加等寬五進位編號後綴，再按音節頻率平均碼長；後綴使用各方案五鍵列舉，不是實際形輔或重複加調。",
	],
	s2CompletionCenterMs: [
		"上述规则补全码串的 CKT 模型中心耗时，单位毫秒；带调取来源的 sound.upperMs。同表比较任务成本，不能解释为输入一个汉字的真人耗时。",
		"CKT model time for the rule-completed S2 strings, in ms; toned values use source sound.upperMs. A task-cost comparison, not observed human time per Chinese character.",
		"上述規則補全碼串的 CKT 模型中心耗時，單位毫秒；帶調取來源的 sound.upperMs。同表比較任務成本，不能解釋為輸入一個漢字的真人耗時。",
	],
	s2DifferentKeySameFingerRate: [
		"裸音节两键中，两键不同但分配给同一手指的频率加权比例；不含相同键连按。减少它是局部人体工学目标，不单独证明更快。",
		"Frequency-weighted share of bare syllable pairs using different keys on the same finger; excludes repeated keys. Lower is an ergonomic objective, not proof of greater speed.",
		"裸音節兩鍵中，兩鍵不同但分配給同一手指的頻率加權比例；不含相同鍵連按。減少它是局部人體工學目標，不單獨證明更快。",
	],
	cktV3: [
		"逐词长独立候选池的历史补全成本模型，使用旧 CKT 与辅码、选重认知成本，按 1:3:1:1 词长权重及四次幂归一化汇总，S005 为 10；不含 v4 的跨词长联合竞争。",
		"Historical completion model with independent word-length pools, older CKT and auxiliary/selection cognition. Length weights 1:3:1:1, fourth-power normalization, S005=10. Does not include v4 cross-length competition.",
		"逐詞長獨立候選池的歷史補全成本模型，使用舊 CKT 與輔碼、選重認知成本，按 1:3:1:1 詞長權重及四次冪歸一化彙總，S005 為 10；不含 v4 的跨詞長聯合競爭。",
	],
	cktV4: [
		"引入原生路由、四码联合候选池、逐级补辅、扫描和翻页成本的模型分。运动耗时＋认知耗时逐轨相对 S005 归一化，再取加权四次幂均值；越低代表本模型任务成本越小。",
		"Model score with native routes, shared four-key pools, staged auxiliaries, scanning and paging. Motor plus cognitive costs are normalized per track against S005 and combined by a weighted fourth-power mean. Lower means lower modeled task cost.",
		"引入原生路由、四碼聯合候選池、逐級補輔、掃描和翻頁成本的模型分。運動耗時＋認知耗時逐軌相對 S005 歸一化，再取加權四次冪均值；越低代表本模型任務成本越小。",
	],
	cktV5: [
		"延续 v4 的补全任务，以 v5 长码运动／错误模型计分；无调汇总形、调辅八轨，带调使用纯形四轨。各代分数的模型和参考不同，不能跨版本直接相减。",
		"Retains the v4 completion task with v5 long-code motor/error handling. Eight shape/tone tracks untoned, four shape-only tracks toned. Models and references differ across versions; do not subtract their scores.",
		"延續 v4 的補全任務，以 v5 長碼運動／錯誤模型計分；無調彙總形、調輔八軌，帶調使用純形四軌。各代分數的模型和參考不同，不能跨版本直接相減。",
	],
	cktV51: [
		"v5.1 在本代发布的路由、候选池和辅序下计分；保留方案专属生产辅序。它是 v5.2 的对照基线，不能把更换辅序带来的收益称为纯声韵布局收益。",
		"v5.1 uses its published routes, candidate pools and layout-specific production policies. It is the v5.2 comparison baseline; auxiliary-policy gains are not isolated initial/final-layout gains.",
		"v5.1 在本代發布的路由、候選池和輔序下計分；保留方案專屬生產輔序。它是 v5.2 的對照基線，不能把更換輔序帶來的收益稱為純聲韻布局收益。",
	],
	ensembleV3: [
		"A7E-v3 为该历史版本对冻结编码合同的综合当量，混合公开击键当量与几何模型；不是补全 CKT v3。仅同版本同口径横比，缺测不补零。",
		"Historical A7E-v3 ensemble over frozen contracts, combining public keystroke-equivalent and geometry models. Not completion CKT v3. Compare within this version; missing values are not zero.",
		"A7E-v3 為該歷史版本對凍結編碼合同的綜合當量，混合公開擊鍵當量與幾何模型；不是補全 CKT v3。僅同版本同口徑橫比，缺測不補零。",
	],
	ensembleV4: [
		"A7E-v4 按本代冻结权重、参考前沿及四阶广义均值汇总，公开击键当量与几何模型各占一半。不是 CKT v4，也不是毫秒。",
		"A7E-v4 uses its frozen contract weights, reference frontier and fourth-order generalized mean; public keystroke equivalents and geometry each contribute half. Not CKT v4 or milliseconds.",
		"A7E-v4 按本代凍結權重、參考前沿及四階廣義均值彙總，公開擊鍵當量與幾何模型各占一半。不是 CKT v4，也不是毫秒。",
	],
	ensembleV5: [
		"A7E-v5 仅用旧 CKT 对 20 个固定编码合同计分，沿用本代权重、长码保护和冻结参考；不是原生逐级补全 CKT v5。",
		"A7E-v5 scores 20 fixed encoding contracts using older CKT only, with its versioned weights, long-code guard and frozen references. Not native staged-completion CKT v5.",
		"A7E-v5 僅用舊 CKT 對 20 個固定編碼合同計分，沿用本代權重、長碼保護和凍結參考；不是原生逐級補全 CKT v5。",
	],
	ensembleV6CW150: [
		"19 个字词合同（不含抽象 S2），各轨 CKT 加「150 ms×非首选率」，按字词平衡权重及四次幂均值汇总，S005=10；150 ms 是情景参数。",
		"19 character/word contracts, excluding abstract S2. Each track adds 150 ms × non-first rate to CKT, then uses character/word-balanced weights and a fourth-power mean; S005=10. 150 ms is a scenario parameter.",
		"19 個字詞合同（不含抽象 S2），各軌 CKT 加「150 ms×非首選率」，按字詞平衡權重及四次冪均值彙總，S005=10；150 ms 是情景參數。",
	],
	aggregateSelectionRate: [
		"CKT v4 终止阶段仍不是首选的频率质量占比；在形／调辅两模式、单字至四字八轨中按 1:3:1:1 汇总。不是 v5.2 选重率；带调缺少对应汇总时留空。",
		"Frequency mass still non-first at the terminal CKT v4 stage, aggregated over eight shape/tone and length tracks with 1:3:1:1 weights. Not v5.2 selection; toned aggregates remain missing when unpublished.",
		"CKT v4 終止階段仍不是首選的頻率質量占比；在形／調輔兩模式、單字至四字八軌中按 1:3:1:1 彙總。不是 v5.2 選重率；帶調缺少對應彙總時留空。",
	],
	aggregateFirstAuxRate: [
		"CKT v4 八轨中实际需要第一辅键的频率加权比例，词长权重 1:3:1:1；较低表示较少触发该步骤，不代表总体速度一定更快。",
		"Weighted frequency share needing the first auxiliary in the eight CKT v4 tracks; length weights 1:3:1:1. Lower means fewer such steps, not necessarily faster total input.",
		"CKT v4 八軌中實際需要第一輔鍵的頻率加權比例，詞長權重 1:3:1:1；較低表示較少觸發該步驟，不代表總體速度一定更快。",
	],
	aggregateSecondAuxRate: [
		"CKT v4 八轨中实际需要第二辅键的频率加权比例，词长权重 1:3:1:1；它是所有词条中的比例，不是已用第一辅词条中的条件比例。",
		"Weighted frequency share needing the second auxiliary in the eight CKT v4 tracks; weights 1:3:1:1. Denominator is all items, not just those using a first auxiliary.",
		"CKT v4 八軌中實際需要第二輔鍵的頻率加權比例，詞長權重 1:3:1:1；它是所有詞條中的比例，不是已用第一輔詞條中的條件比例。",
	],
	dailyLeftRightLoad: [
		"同一八场景文稿共 2149 击键，依次显示左手次数:右手次数／左手占比。含标点，不含辅码、空格及选重；仅以接近 50% 衡量双手均衡。",
		"Same daily eight-scenario corpus, 2149 strokes: left count:right count / left share. Includes punctuation, excludes auxiliaries, space and selection. Closeness to 50% measures hand balance only.",
		"同一八場景文稿共 2149 擊鍵，依次顯示左手次數:右手次數／左手占比。含標點，不含輔碼、空格及選重；僅以接近 50% 衡量雙手均衡。",
	],
	dailySameHandRate: [
		"该日常文稿相邻击键由同一手完成的比例；低值表示更多换手。连按、滚动和键距仍会影响速度，不能单独用它作速度结论。",
		"Share of adjacent daily-corpus strokes assigned to the same hand. Lower means more hand alternation; repeats, rolls and distances still affect speed.",
		"該日常文稿相鄰擊鍵由同一手完成的比例；低值表示更多換手。連按、滾動和鍵距仍會影響速度，不能單獨用它作速度結論。",
	],
	dailyMeanEffectiveDistance: [
		"moving-hand 模型逐键跟踪手的位置，取日常文稿的平均有效移动距离；为模型距离单位，不是厘米，也不是耗时。",
		"Mean effective movement distance while the moving-hand model tracks hand positions through the daily corpus. Model distance units, not centimeters or time.",
		"moving-hand 模型逐鍵追蹤手的位置，取日常文稿的平均有效移動距離；為模型距離單位，不是公分，也不是耗時。",
	],
	leftPinkyQAZPeak20Contracts: [
		"20 个冻结编码合同各自的 Q/A/Z 左小指键组击键占比，再取最大值；分母是该合同总击键，不是字数。降低它用于避免最坏场景负担。",
		"Maximum Q/A/Z left-pinky key-group share across 20 frozen contracts. Each share uses that contract's total strokes, not characters; lower limits worst-case burden.",
		"20 個凍結編碼合同各自的 Q/A/Z 左小指鍵組擊鍵占比，再取最大值；分母是該合同總擊鍵，不是字數。降低它用於避免最壞場景負擔。",
	],
	rightPinkyPeak20Contracts: [
		"20 合同各自 P 区右小指键组的击键占比最大值，包含模型分配的右侧标点键；不能只看字母 P 的次数。",
		"Maximum right-pinky P-area stroke share across 20 contracts, including right-side punctuation keys assigned by the model. Not just the P key count.",
		"20 合同各自 P 區右小指鍵組的擊鍵占比最大值，包含模型分配的右側標點鍵；不能只看字母 P 的次數。",
	],
	maxFingerPeak20Contracts: [
		"在每个合同统计每根手指的击键占比，再跨 20 合同和手指取最大值；降低它只表示减少负载集中，不保证其余手指更舒适。",
		"Maximum per-finger stroke share over all fingers and all 20 contracts. Lower reduces concentration; it does not alone establish comfort for other fingers.",
		"在每個合同統計每根手指的擊鍵占比，再跨 20 合同和手指取最大值；降低它只表示減少負載集中，不保證其餘手指更舒適。",
	],
	dailyEightScenarioMovingHand: [
		"同一 2149 键日常文稿的 moving-hand 综合模型分，按上游定义越高越好；包括标点，排除辅码、空格和选重，不是每分钟字数。",
		"Moving-hand model score for the same 2149-stroke daily corpus; higher is better by the source definition. Includes punctuation, excludes auxiliaries, space and selection. Not characters per minute.",
		"同一 2149 鍵日常文稿的 moving-hand 綜合模型分，按上游定義越高越好；包括標點，排除輔碼、空格和選重，不是每分鐘字數。",
	],
	homeShareS2: [
		"裸两键音节轨在模型主行键区上的击键占比，按冻结音节权重统计；较高表示较多击键留在主行，不是整体速度排名。",
		"Frozen-syllable-weighted stroke share on the model's home-row key set in bare S2. Higher means more home-row use, not greater overall speed.",
		"裸兩鍵音節軌在模型主行鍵區上的擊鍵占比，按凍結音節權重統計；較高表示較多擊鍵留在主行，不是整體速度排名。",
	],
	indexFingerTYBPeak20Contracts: [
		"20 合同中 T/Y/B 三个远伸食指键的合计击键占比最大值；不是双食指所有键的总负载，低值表示较少使用这组远键。",
		"Maximum combined T/Y/B far-reach index-key share across 20 contracts. Not the load of all index-finger keys; lower means fewer strokes on this reach group.",
		"20 合同中 T/Y/B 三個遠伸食指鍵的合計擊鍵占比最大值；不是雙食指所有鍵的總負載，低值表示較少使用這組遠鍵。",
	],
	homeFloor20Contracts: [
		"来源保留的含形辅主行下限：min(C4-Snow.home, WX-Snow-12.home)，即完整两形辅的单字／二字词两合同中较低的主行击键占比；并非把 20 合同全部取最小，也不是 v5.2 逐级停码终局值。",
		"Source shape-auxiliary home-row floor: min(C4-Snow.home, WX-Snow-12.home), the lower home-row share of full-two-shape-auxiliary character and two-word contracts. Not the minimum of all 20 contracts or the v5.2 stopping-stage result.",
		"來源保留的含形輔主行下限：min(C4-Snow.home, WX-Snow-12.home)，即完整兩形輔的單字／二字詞兩合同中較低的主行擊鍵占比；並非把 20 合同全部取最小，也不是 v5.2 逐級停碼終局值。",
	],
	legalSyllables: [
		"无调采用 Common399 的 399 个音节，带调采用 1407 个合法带调音节；这是被编码对象的数量，不是键域容量，不单独判优。",
		"399 Common399 syllables untoned, 1407 legal tone-marked syllables toned. Counts encoded objects, not key-space capacity. Descriptive only.",
		"無調採用 Common399 的 399 個音節，帶調採用 1407 個合法帶調音節；這是被編碼對象的數量，不是鍵域容量，不單獨判優。",
	],
	staticVacancies: [
		"空码＝两键键域容量−已占用码位 U。显示「空码数／容量（空码率）」；当前冰雪鹮道为 31/546（21×26，5.678%），冰雪莲道为 15/441（21×21，3.401%），不是除以 1407。空码可留作快捷入口，但同域重码增加也会腾出空码，故不笼统判大／小优劣，不颁奖。研究音节域不同于实际系统词典，不等于运行时声声空桶。",
		"Vacancies = two-key capacity − occupied buckets U. Shown as empty/capacity (empty rate): current Huandao 31/546 (21×26, 5.678%), Liandao 15/441 (21×21, 3.401%), not /1407. Empty slots may host shortcuts, but collisions can also create vacancies; no monotonic quality ranking or awards. Research inventory differs from the runtime dictionary and onset-onset vacant buckets.",
		"空碼＝兩鍵鍵域容量−已占用碼位 U。顯示「空碼數／容量（空碼率）」；目前冰雪鹮道為 31/546（21×26，5.678%），冰雪蓮道為 15/441（21×21，3.401%），不是除以 1407。空碼可留作快捷入口，但同域重碼增加也會騰出空碼，故不籠統判大／小優劣，不頒獎。研究音節域不同於實際系統詞典，不等於執行時聲聲空桶。",
	],
	cktV61: [
		"修正后的 CKT 6.1 v7 使用单字、二／三／四／五字以上词五轨及按键域冻结的 q；每档认知倍率下，经典冰雪键道／冰雪三拼主分均值为 10。无调布局列取形、调两成员最终主分算术平均。B04 缺测；不与 v5.2 作差。",
		"Corrected CKT 6.1 v7 uses five tracks, including words of 5+ characters, with capacity-specific frozen q. Classic Jiandao/Sanpin mean score is 10 at each cognitive multiplier. Untoned layout columns average final shape/tone member scores. B04 is missing; do not subtract v5.2 scores.",
		"修正後的 CKT 6.1 v7 使用單字、二／三／四／五字以上詞五軌及按鍵域凍結的 q；每檔認知倍率下，經典冰雪鍵道／冰雪三拼主分均值為 10。無調布局欄取形、調兩成員最終主分算術平均。B04 缺測；不與 v5.2 作差。",
	],
	cktV52: [
		"保持 v5.1 路由、候选池及生产辅序，长码采用分块成功／错误成本：Q5=Q4(ABCD)×Q2(DE)，Q6=Q4(ABCD)×Q3(DEF)。各轨相对 S005 归一化后按四次幂均值汇总，S005=10；不是实测速度。",
		"Keeps v5.1 routing, pools and production policies; long codes use block success/error costs: Q5=Q4(ABCD)×Q2(DE), Q6=Q4(ABCD)×Q3(DEF). Fourth-power aggregation after per-track S005 normalization, S005=10. Not measured speed.",
		"保持 v5.1 路由、候選池及生產輔序，長碼採用分塊成功／錯誤成本：Q5=Q4(ABCD)×Q2(DE)，Q6=Q4(ABCD)×Q3(DEF)。各軌相對 S005 歸一化後按四次冪均值彙總，S005=10；不是實測速度。",
	],
	v52MotorUpperMs: [
		"v5.2 逐轨频率加权的编码运动与误击恢复模型耗时，再按 1:3:1:1 词长权重平均；不含辅码回忆、扫描及翻页认知项，不是输入法反馈延迟。",
		"v5.2 frequency-weighted motor and error-recovery model time, then averaged with 1:3:1:1 length weights. Excludes auxiliary recall, scanning and paging cognition. Not input-method response latency.",
		"v5.2 逐軌頻率加權的編碼運動與誤擊恢復模型耗時，再按 1:3:1:1 詞長權重平均；不含輔碼回憶、掃描及翻頁認知項，不是輸入法回饋延遲。",
	],
	v52CognitiveMs: [
		"加权辅码回忆与候选处理成本。默认每次辅码 300 ms、非首选决策 600 ms、每排除候选 50 ms、每翻页 300 ms，页长 6；这些是情景系数，不是真人测量常数。",
		"Weighted auxiliary recall and candidate handling. Defaults: 300 ms per auxiliary, 600 ms non-first decision, 50 ms per rejected candidate, 300 ms per page; page size 6. Scenario assumptions, not measured human constants.",
		"加權輔碼回憶與候選處理成本。預設每次輔碼 300 ms、非首選決策 600 ms、每排除候選 50 ms、每翻頁 300 ms，頁長 6；這些是情景係數，不是真人測量常數。",
	],
	v52EffectiveMs: [
		"加权有效耗时＝加权运动耗时＋加权认知耗时，单位 ms／模型字词项。词长权重不是汉字字数分母，不能直接用 60000 除它得出每分钟字数。",
		"Weighted effective time = motor + cognitive time, ms per model item. Length weights are not a per-character denominator; 60000 divided by this is not Chinese characters per minute.",
		"加權有效耗時＝加權運動耗時＋加權認知耗時，單位 ms／模型字詞項。詞長權重不是漢字字數分母，不能直接用 60000 除它得出每分鐘字數。",
	],
	v52SelectionRate: [
		"v5.2 所有可用辅码走完后，目标仍非首选的频率加权比例。分母为全体词条质量，而非重码词条；不同于裸码 miss 或 v4 两辅观察面。",
		"Frequency mass still non-first after all available v5.2 auxiliary stages, divided by all item mass. Not bare-code miss or the v4 two-auxiliary observation.",
		"v5.2 所有可用輔碼走完後，目標仍非首選的頻率加權比例。分母為全體詞條質量，而非重碼詞條；不同於裸碼 miss 或 v4 兩輔觀察面。",
	],
	v52MeanRejectedCandidates: [
		"每项终局目标排名 r 之前需排除的候选数 r−1 的频率加权期望，包含首选项的 0；不是仅对选重项求平均，也不等于选重率。",
		"Frequency-weighted expected rejected candidates r−1 before terminal target rank r, including zero for first choices. Not conditional on selection and not the selection rate.",
		"每項終局目標排名 r 之前需排除的候選數 r−1 的頻率加權期望，包含首選項的 0；不是僅對選重項求平均，也不等於選重率。",
	],
	v52MeanPageActions: [
		"页长为 6，每项翻页次数 floor((r−1)/6) 的频率加权期望，包含不用翻页的 0；不能从平均候选排名直接推算。",
		"Expected page actions floor((r−1)/6), frequency-weighted over all items including zeros. Cannot be recovered from mean candidate rank alone.",
		"頁長為 6，每項翻頁次數 floor((r−1)/6) 的頻率加權期望，包含不用翻頁的 0；不能從平均候選排名直接推算。",
	],
	v52MeanKeys: [
		"模型各项实际停止阶段的编码串长度（主码与已用辅码）的加权均值，不含完整实战中的标点、Shift、空格和选重动作；不是每汉字实际总按键数。",
		"Weighted code-string length at each modeled stopping stage, including main code and used auxiliaries. Excludes full-text punctuation, Shift, spaces and selection actions; not total physical strokes per character.",
		"模型各項實際停止階段的編碼串長度（主碼與已用輔碼）的加權均值，不含完整實戰中的標點、Shift、空格和選重動作；不是每漢字實際總按鍵數。",
	],
	v52PointOptimalDefault: [
		"只在默认认知成本点另行搜索辅序所得的 v5.2 最优情景分，可能不是生产稳健辅序；「未重选辅序」是缺测，不能拿生产分代填。",
		"v5.2 score after a separate auxiliary-policy search at default cognitive costs. May differ from the robust production policy. An unperformed search is missing data, not a production-score substitute.",
		"只在預設認知成本點另行搜尋輔序所得的 v5.2 最優情景分，可能不是生產穩健輔序；「未重選輔序」是缺測，不能拿生產分代填。",
	],
	v52PointOptimalDoubled: [
		"只在两倍认知成本点重新搜索辅序所得的 v5.2 分数；与保持生产辅序的「认知成本 ×2」行不同，不代表实测速度。",
		"v5.2 score from a separate policy search at doubled cognitive costs. Unlike the ×2 row, which retains production policies. Not measured speed.",
		"只在兩倍認知成本點重新搜尋輔序所得的 v5.2 分數；與保持生產輔序的「認知成本 ×2」行不同，不代表實測速度。",
	],
	terminalHome: [
		"在 v5.2 各词条实际停止编码处累计击键后，主行键占总编码击键的比例；越高表示更少离开主行，仅为局部目标。",
		"Home-row share of code strokes accumulated at actual v5.2 stopping stages. Higher means less off-home-row use, a local ergonomic objective only.",
		"在 v5.2 各詞條實際停止編碼處累計擊鍵後，主行鍵占總編碼擊鍵的比例；越高表示更少離開主行，僅為局部目標。",
	],
	terminalUpper: [
		"v5.2 终局编码击键在键盘上排的比例；与主行、下排共同说明分布。不能脱离键位和手指负载，直接认为越少越好，故不颁奖。",
		"Upper-row share of terminal v5.2 code strokes. Describes row distribution with home/lower shares; less is not automatically better without key/finger context. No awards.",
		"v5.2 終局編碼擊鍵在鍵盤上排的比例；與主行、下排共同說明分布。不能脫離鍵位和手指負載，直接認為越少越好，故不頒獎。",
	],
	terminalLower: [
		"v5.2 终局编码击键在键盘下排的比例，只展示分布；不能仅凭上下排比例判定舒适度或速度，故不颁奖。",
		"Lower-row share of terminal v5.2 code strokes, descriptive only. Row share alone does not establish comfort or speed. No awards.",
		"v5.2 終局編碼擊鍵在鍵盤下排的比例，只展示分布；不能僅憑上下排比例判定舒適度或速度，故不頒獎。",
	],
	terminalLeftPinky: [
		"v5.2 终局编码中归属左小指键组的击键占比；含实际用到的辅键，不是 20 固定合同的最坏峰值。低值表示减轻此指负担。",
		"Left-pinky share of terminal v5.2 code strokes, including used auxiliaries. Not the worst peak across 20 fixed contracts. Lower reduces this finger's burden.",
		"v5.2 終局編碼中歸屬左小指鍵組的擊鍵占比；含實際用到的輔鍵，不是 20 固定合同的最壞峰值。低值表示減輕此指負擔。",
	],
	terminalRightPinky: [
		"v5.2 终局编码中归属右小指键组的击键占比；低值为该指减负目标，不保证总成本最优。",
		"Right-pinky share of terminal v5.2 code strokes. Lower targets this finger's burden, not necessarily minimum total cost.",
		"v5.2 終局編碼中歸屬右小指鍵組的擊鍵占比；低值為該指減負目標，不保證總成本最優。",
	],
	terminalMaxFinger: [
		"v5.2 终局各指击键占比的最大值，用来观察负载是否过度集中；不是对每个词条的最大值逐项平均。",
		"Largest finger share in the aggregate terminal v5.2 code load. Measures concentration; not the mean of per-item maximum finger shares.",
		"v5.2 終局各指擊鍵占比的最大值，用來觀察負載是否過度集中；不是對每個詞條的最大值逐項平均。",
	],
	terminalLeftShare: [
		"v5.2 终局总编码击键中左手承担的比例，按与 50% 的绝对差排名；不是比例越低越好，也不是比例越高越好。",
		"Left-hand share of terminal v5.2 code strokes. Rank by absolute distance from 50%, not by raw ascending or descending share.",
		"v5.2 終局總編碼擊鍵中左手承擔的比例，按與 50% 的絕對差排名；不是比例越低越好，也不是比例越高越好。",
	],
	terminalDifferentKeySameFinger: [
		"v5.2 停码编码串内相邻两键不同但同指的加权比例，排除同键连按；低值只代表减少这类同指动作。",
		"Weighted adjacent transitions within terminal v5.2 strings using different keys on the same finger; excludes repeated keys. Lower reduces this transition type only.",
		"v5.2 停碼編碼串內相鄰兩鍵不同但同指的加權比例，排除同鍵連按；低值只代表減少這類同指動作。",
	],
	terminalSameFinger: [
		"v5.2 终局相邻键同指比例，包括同键连按；因此通常高于异键同指率。低值是局部同指减负目标，并非每种同键连按都慢。",
		"Terminal v5.2 same-finger transition share, including repeated keys; therefore usually above different-key same-finger share. A local ergonomic target; repeated keys are not invariably slow.",
		"v5.2 終局相鄰鍵同指比例，包括同鍵連按；因此通常高於異鍵同指率。低值是局部同指減負目標，並非每種同鍵連按都慢。",
	],
	terminalSameHand: [
		"v5.2 终局编码串内相邻击键同手的比例；与交替率互补。表中低值只表示较多换手，不单独断言更快。",
		"Same-hand transition share within terminal v5.2 strings, complementary to alternation. Lower means more hand switching, not independently greater speed.",
		"v5.2 終局編碼串內相鄰擊鍵同手的比例；與交替率互補。表中低值只表示較多換手，不單獨斷言更快。",
	],
	terminalAlternation: [
		"v5.2 终局相邻击键在左右手间切换的比例，等于 1−同手率；与同手率是一对互补指标，不能当作两份独立优势相加。",
		"Terminal v5.2 hand-switching share = 1 − same-hand share. Complementary measures, not two independent advantages to add together.",
		"v5.2 終局相鄰擊鍵在左右手間切換的比例，等於 1−同手率；與同手率是一對互補指標，不能當作兩份獨立優勢相加。",
	],
	nativeHomeFloor: [
		"只看带调生产方案的单字、二／三／四字纯形四轨，取各轨主行击键占比的最小值；越高表示最差轨仍较少离开主行。无调不适用。",
		"Minimum home-row stroke share over the four native toned shape tracks (character, word2/3/4). Higher improves the worst track's home-row use. Untoned: N/A.",
		"只看帶調生產方案的單字、二／三／四字純形四軌，取各軌主行擊鍵占比的最小值；越高表示最差軌仍較少離開主行。無調不適用。",
	],
	nativeLeftPinkyPeak: [
		"带调原生纯形四轨中左小指击键占比的最大值；分母为各轨编码击键，非 20 合同峰值。",
		"Maximum left-pinky stroke share over the four native toned shape tracks. Each track uses code strokes as denominator; not the 20-contract peak.",
		"帶調原生純形四軌中左小指擊鍵占比的最大值；分母為各軌編碼擊鍵，非 20 合同峰值。",
	],
	nativeRightPinkyPeak: [
		"带调原生纯形四轨中右小指击键占比的最大值；低值表示最坏轨的此指负担更少。",
		"Maximum right-pinky stroke share over the four native toned shape tracks. Lower reduces this finger's worst-track burden.",
		"帶調原生純形四軌中右小指擊鍵占比的最大值；低值表示最壞軌的此指負擔更少。",
	],
	nativeMaxFingerPeak: [
		"跨带调原生纯形四轨及所有手指取击键占比最大值；观察最坏轨的负载集中程度。",
		"Maximum finger stroke share across all fingers and four native toned shape tracks. Measures worst-track load concentration.",
		"跨帶調原生純形四軌及所有手指取擊鍵占比最大值；觀察最壞軌的負載集中程度。",
	],
	nativeTYBPeak: [
		"带调原生纯形四轨中 T/Y/B 远伸食指键组的合计击键占比最大值；不等于两根食指总负载。",
		"Maximum combined T/Y/B reach-key share across four native toned shape tracks. Not the full load of both index fingers.",
		"帶調原生純形四軌中 T/Y/B 遠伸食指鍵組的合計擊鍵占比最大值；不等於兩根食指總負載。",
	],
	fourCodeCrossAffected: [
		"各词长 Top 500/1000/2000/5000/10000 五个标准四码截面中，参与跨词长碰撞的词条比例，再对五截面平均；不是实际补辅终局选重率。",
		"Mean over five standard four-key cuts (Top 500/1000/2000/5000/10000 per length) of the item share in cross-length collisions. Not actual terminal selection after auxiliaries.",
		"各詞長 Top 500/1000/2000/5000/10000 五個標準四碼截面中，參與跨詞長碰撞的詞條比例，再對五截面平均；不是實際補輔終局選重率。",
	],
	fourCodeCrossFirstChoiceLoss: [
		"同样五截面中，因为加入其他词长竞争而失去本词长首选的词条比例，取五截面平均；与「参与碰撞」不同，首选未变的词不计损失。",
		"Mean share over the same five cuts losing their within-length first choice when other lengths join the pool. Unlike affected share, a collision with unchanged first choice is not a loss.",
		"同樣五截面中，因為加入其他詞長競爭而失去本詞長首選的詞條比例，取五截面平均；與「參與碰撞」不同，首選未變的詞不計損失。",
	],
};

for (const [prefix, version] of [
	["cktV52", "v5.2"],
	["cktV61", "6.1 v7"],
]) {
	for (const [suffix, multiplier] of [
		["Doubled", 2],
		["Tripled", 3],
		["Quintupled", 5],
	] as const) {
		definitions[`${prefix}Cost${suffix}`] = [
			`CKT ${version} 的认知成本 ×${multiplier} 情景：候选与对应参考轨的全部认知项同时乘 ${multiplier}，运动项及生产辅序不变，再按本版本归一化；不是总分直接乘 ${multiplier}，也不是重新搜索辅序。`,
			`CKT ${version} at cognitive costs ×${multiplier}: scale all cognitive terms for both candidate and matching reference tracks by ${multiplier}; keep motor costs and production policies fixed, then normalize within this version. Neither score multiplication nor policy reselection.`,
			`CKT ${version} 的認知成本 ×${multiplier} 情景：候選與對應參考軌的全部認知項同時乘 ${multiplier}，運動項及生產輔序不變，再按本版本歸一化；不是總分直接乘 ${multiplier}，也不是重新搜尋輔序。`,
		];
	}
}
for (const [key, order] of [
	["v52FirstAuxRate", 1],
	["v52SecondAuxRate", 2],
	["v52ThirdAuxRate", 3],
] as const) {
	definitions[key] = [
		`v5.2 中实际使用第 ${order} 辅键的词条频率质量占比，分母为全体词条，非上一级残余词条；按 1:3:1:1 汇总。四码补主码阶段不算辅键；0 可能表示合同无此阶段或语料无需使用，不能与缺测混淆。`,
		`Frequency mass using auxiliary ${order} in v5.2, over all items rather than previous-stage residuals; length weights 1:3:1:1. Main-code completion is not an auxiliary. Zero may mean no such stage or no demand, unlike missing data.`,
		`v5.2 中實際使用第 ${order} 輔鍵的詞條頻率質量占比，分母為全體詞條，非上一級殘餘詞條；按 1:3:1:1 彙總。四碼補主碼階段不算輔鍵；0 可能表示合同無此階段或語料無需使用，不能與缺測混淆。`,
	];
}

export function metricNoteId(language: BenchmarkLanguage, key: string) {
	return `${language}-benchmark-metric-${key}`;
}

export function renderMetricNotes(
	rows: readonly BenchmarkRow[],
	language: BenchmarkLanguage,
) {
	const index = { zh: 0, en: 1, zht: 2 }[language];
	return rows
		.map(([key, labels], number) => {
			const note = definitions[key]?.[index];
			if (!note) throw new Error(`指标缺少${language}注释：${key}`);
			return `<a id="${metricNoteId(language, key)}"></a>\n\n**[${number + 1}] ${labels[language]}**：${note}`;
		})
		.join("\n\n");
}

// GitHub 原生脚注统一移到页底；显式锚点让各语言注释留在本表之后。
export function localBenchmarkNotes(markdown: string) {
	return markdown
		.replace(
			/^\[\^((?:zh|en|zht)-benchmark-(?:toned|missing|v52)(?:-[a-f0-9]+)?)\]: (.+)$/gm,
			(_match, id, note) =>
				`<a id="${id}"></a>\n\n**[${id.includes("-toned") ? "T" : id.includes("-missing") ? "?" : "V"}]** ${note}`,
		)
		.replace(
			/\[\^((?:zh|en|zht)-benchmark-(?:toned|missing|v52)(?:-[a-f0-9]+)?)\]/g,
			(_match, id) =>
				`[${id.includes("-toned") ? "T" : id.includes("-missing") ? "?" : "V"}](#${id})`,
		);
}
