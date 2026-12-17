"""Build a traceable corpus without consulting any input-method scores.

Requires Python regex. Raw downloads are pinned in multidomain-sources.json.
Output is private/local research data, never a claim of manual review by this agent.
"""
import collections
import hashlib
import json
import pathlib
import sys
import urllib.request
import zipfile
import regex as re

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / "output/multidomain-v1"
RAW = OUT / "raw"
SEED = "snow-multidomain-v1"
DOMAINS = {
    "daily_dialogue": ("日常交流与情绪", "心情 烦恼 开心 难过 朋友 聊天 感情 紧张 安慰 担心"),
    "life_qa": ("生活办事与问答", "办理 身份证 护照 手续 邮局 快递 银行卡 挂失 预约 退票"),
    "work": ("工作协作与事务", "同事 经理 会议 加班 招聘 面试 职场 简历 办公室 客户 辞职"),
    "shopping": ("购物消费", "购物 商品 商场 超市 退货 便宜 打折 网购 促销 质量 售后"),
    "travel": ("旅行交通", "旅行 旅游 景点 地铁 火车 公交 飞机 车站 出租车 游客 酒店"),
    "education": ("学习教育", "学习 教育 老师 学生 学校 考试 作业 家长 课堂 成绩"),
    "technology": ("科技数码软件", "软件 电脑 手机 程序 互联网 系统 芯片 技术 网络 机器人"),
    "finance": ("财经经营", "经济 企业 投资 股市 股票 金融 贷款 融资 经营 利润 银行"),
    "society": ("社会公共事务", "社会 政府 公共 市民 改革 城市 政策 社区 志愿者 民生"),
    "sports": ("体育运动", "比赛 球员 足球 篮球 运动员 健身 冠军 奥运 球队 乒乓球"),
    "arts": ("影视音乐文化", "电影 导演 演员 音乐 歌手 演唱 电视剧 观众 剧情 舞蹈"),
    "narrative": ("叙事与故事", "一天 从前 故事 老人 年轻人 小时候 童年 父亲 母亲 回忆"),
    "history": ("历史人文", "历史 朝代 皇帝 古代 文物 遗址 王朝 考古 唐朝 宋朝 清朝"),
    "science": ("自然科学地理", "动物 植物 生物 地球 宇宙 太阳 科学 气候 海洋 地理 物理"),
    "health": ("健康医疗", "健康 医院 医生 疾病 治疗 病人 患者 睡眠 病毒 感冒"),
    "law": ("法律案例与规则", "法律 法院 合同 诉讼 违法 犯罪 律师 判决 权利 责任"),
    "home": ("居家住房维护", "房子 住房 装修 厨房 家务 打扫 卫生间 洗衣 租房 房东 家具"),
    "food": ("饮食餐饮", "吃饭 餐厅 餐馆 饭店 食物 做饭 烹饪 蔬菜 水果 味道 早餐"),
}


def sha(b):
    return hashlib.sha256(b if isinstance(b, bytes) else b.encode()).hexdigest()


def han(t):
    return len(re.findall(r"\p{Script=Han}", t))


def dump(p, x):
    p.write_text(json.dumps(x, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def load(p):
    return json.loads(p.read_text(encoding="utf-8"))


def jsonl(p):
    return [json.loads(s) for s in p.read_text(encoding="utf-8").split("\n") if s.strip()]


def documents():
    for i, line in enumerate((RAW / "csl.tsv").read_text(encoding="utf-8").splitlines()):
        fields = line.split("\t")
        if len(fields) == 3:
            yield dict(id=f"csl/{i}", family="csl", genre="journal-abstract", discipline=fields[2], text=fields[1])
    for kind in ("d", "m"):
        for text, _, id_ in load(RAW / f"c3-{kind}.json"):
            yield dict(id=f"c3-{kind}/{id_}", family="c3", genre="exam-dialogue" if kind == "d" else "exam-prose", text="\n".join(text))
    for article in load(RAW / "cmrc.json")["data"]:
        # A Wikipedia article, not its individual QA pairs, is the sampling unit.
        yield dict(id="cmrc/" + article["title"], family="wikipedia", genre="encyclopedia", text="\n".join(p["context"] for p in article["paragraphs"]))
    with zipfile.ZipFile(RAW / "crosswoz.zip") as z:
        data = json.loads(z.read("test.json"))
        for id_, row in data.items():
            yield dict(id="crosswoz/"+id_, family="crosswoz", genre="task-dialogue", text="\n".join(m["content"] for m in row["messages"]))
    for row in load(RAW / "naturalconv-dialog_release.json"):
        yield dict(id="naturalconv/"+row["dialog_id"], family="naturalconv", genre="topic-dialogue", cluster="naturalconv-document/"+str(row["document_id"]), text="\n".join(row["content"]))
    for i, row in enumerate(jsonl(RAW / "lcsts-valid.jsonl")):
        if row["human_label"] == 5:
            yield dict(id=f"lcsts/{i}", family="lcsts", genre="news-microblog", humanLabel=5, text=row["text"])
    for i, row in enumerate(jsonl(RAW / "jec.jsonl")):
        yield dict(id=f"jec/{i}", family="jec", genre="legal-exam", text=row["question"])
    for filename in ("dureader.json", "dureader-dev.json"):
        for row in jsonl(RAW / filename):
            # Use a human answer, not the retrieved web pages or fake_answers.
            for answer in row["answers"]:
                if answer != row["question"] and han(answer) >= 50:
                    yield dict(id="dureader/"+str(row["question_id"]), family="dureader", genre="human-answer", question=row["question"], text=answer)
                    break


def excerpts(doc):
    text = doc["text"]
    # Contiguous complete sentences/turns; offsets refer to the unmodified text.
    units = list(re.finditer(r"[^。！？!?\n]+(?:[。！？!?]+|\n|$)", text))
    for i, unit in enumerate(units):
        end = unit.end()
        for nxt in units[i+1:]:
            if han(text[unit.start():end]) >= 85:
                break
            if han(text[unit.start():nxt.end()]) > 120:
                break
            end = nxt.end()
        part = text[unit.start():end]
        n = han(part)
        if not 60 <= n <= 120:
            continue
        if re.search(r"https?://|www\.|[<>]|[_＿]{2,}|（\s*）|\(\s*\)|如下图|如图所示|点击这里|点击查看", part):
            continue
        if n / max(1, len(part)) < .65:
            continue
        yield unit.start(), end, part


def main():
    RAW.mkdir(parents=True, exist_ok=True)
    sources = load(ROOT / "scripts/data/multidomain-sources.json")
    for s in sources:
        p = RAW / s["file"]
        if not p.exists():
            assert "--download" in sys.argv, f"Missing {p}; use --download"
            p.write_bytes(urllib.request.urlopen(s["url"], timeout=120).read())
        assert sha(p.read_bytes()) == s["sha256"], f"Source changed: {p}"
    pools = collections.defaultdict(list)
    originals = {}
    cached = OUT / "pools.json"
    docs = [] if "--resample" in sys.argv else documents()
    if "--resample" in sys.argv:
        pools.update(load(cached))
        originals = load(OUT / "pool-originals.json")
    for doc in docs:
        if doc["id"] in originals:
            continue
        originals[doc["id"]] = doc
        best = {}
        for start, end, text in excerpts(doc):
            for domain, (_, words) in DOMAINS.items():
                if doc["family"] == "jec" and domain != "law":
                    continue
                if domain == "narrative" and doc["genre"] != "exam-prose":
                    continue
                hits = [w for w in words.split() if w in text]
                if len(hits) < 2 and not (doc["family"] == "jec" and domain == "law"):
                    continue
                rank = (-len(hits), sha(SEED + doc["id"] + str(start)))
                item = dict(id=doc["id"], family=doc["family"], genre=doc["genre"], cluster=doc.get("cluster", doc["id"]), start=start, end=end, text=text, hanCharacters=han(text), matchedKeywords=hits)
                if domain not in best or rank < best[domain][0]:
                    best[domain] = (rank, item)
        for domain, (_, item) in best.items():
            pools[domain].append(item)
    if "--resample" not in sys.argv:
        dump(cached, pools)
        dump(OUT / "pool-originals.json", originals)
    used = set()
    family_han = collections.Counter()
    selected = {d: [] for d in DOMAINS}
    sums = collections.Counter()
    grams = []
    # Scarce domains first. Source caps are set before examining scheme results.
    preferences = {
        "daily_dialogue": ["naturalconv", "c3"],
        "life_qa": ["c3", "dureader"], "home": ["c3", "dureader", "naturalconv"],
        "narrative": ["c3"], "work": ["naturalconv", "c3", "wikipedia"],
        "shopping": ["naturalconv", "c3", "lcsts"],
        "travel": ["crosswoz"], "food": ["crosswoz"], "law": ["jec"],
        "science": ["csl", "wikipedia"], "technology": ["csl", "lcsts"],
        "health": ["csl", "lcsts"], "history": ["wikipedia", "csl"],
        "education": ["naturalconv", "c3", "csl", "wikipedia"], "arts": ["lcsts", "wikipedia"],
        "finance": ["lcsts", "csl"], "society": ["lcsts"], "sports": ["lcsts", "wikipedia"],
    }
    for domain in sorted(DOMAINS, key=lambda d: (d != "daily_dialogue", len(pools[d]))):
        pref = preferences[domain]
        pool = sorted(pools[domain], key=lambda x: (pref.index(x["family"]) if x["family"] in pref else 99, sha(SEED+domain+x["id"])))
        for row in pool:
            text = row["text"]
            rejected = {
                "c3-m/m11-224": "pseudo-scientific claim rather than narrative",
                "c3-m/m10-44": "visible transcription typo",
                "cmrc/按司": "missing content in parentheses",
                "cmrc/胡陈乡": "trailing list fragment",
                "naturalconv/2468_0": "campus dining rather than shopping",
                "naturalconv/5899_0": "tennis recovery rather than work",
            }
            if row["id"] in rejected:
                continue
            if re.search(r"[（(][，,、\s]*[）)]|^[\s，,、；;]|[\p{Hiragana}\p{Katakana}\p{Hangul}]", text):
                continue
            if domain == "daily_dialogue" and "dialogue" not in row["genre"]:
                continue
            if domain == "daily_dialogue" and re.search(r"电影|球队|冠军|音乐|演员|比赛|乒乓|网球|麻花", text):
                continue
            if domain == "work" and not re.search(r"会议|经理|客户|招聘|面试|简历|职场|辞职|加班", text):
                continue
            if row["family"] == "crosswoz" and domain not in ("travel", "food"):
                continue
            if domain == "narrative" and not re.search(r"我|从前|有一天|一天，", text):
                continue
            score = len(row["matchedKeywords"])
            scores = {d:sum(w in text for w in words.split()) for d, (_,words) in DOMAINS.items()}
            if domain not in ("daily_dialogue", "life_qa", "narrative", "law") and score < max(scores.values()):
                continue
            if sums[domain] >= 1950 and len(selected[domain]) >= 20:
                break
            if row["cluster"] in used or row["id"] in used:
                continue
            n = row["hanCharacters"]
            if sums[domain]+n > 2100 or family_han[row["family"]]+n > 6900:
                continue
            norm = "".join(re.findall(r"\p{Script=Han}", row["text"]))
            g = {norm[i:i+5] for i in range(len(norm)-4)}
            if any(len(g & old)/len(g | old) > .25 for old in grams):
                continue
            selected[domain].append(row)
            grams.append(g)
            used.update([row["id"], row["cluster"]])
            family_han[row["family"]] += n
            sums[domain] += n
    draft = dict(seed=SEED, status="candidate-not-frozen", sources=sources, poolSizes={d:len(pools[d]) for d in DOMAINS}, familyHan=dict(family_han), domains=[dict(id=d, name=DOMAINS[d][0], hanCharacters=sums[d], documents=selected[d]) for d in DOMAINS])
    dump(OUT / "candidate.json", draft)
    dump(OUT / "originals.json", {r["id"]: originals[r["id"]] for rs in selected.values() for r in rs})
    (OUT / "review.txt").write_text("\n\n".join(f"{d} | {r['id']} | {r['hanCharacters']}\n{r['text']}" for d,rs in selected.items() for r in rs), encoding="utf-8")
    print(json.dumps({"domains":{d:[sums[d],len(selected[d]),len(pools[d])] for d in DOMAINS},"families":dict(family_han)},ensure_ascii=False,indent=2))


if __name__ == "__main__":
    main()
