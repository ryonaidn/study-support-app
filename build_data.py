#!/usr/bin/env python3
"""受験勉強サポート Web版：データ生成スクリプト
~/workspace/study-support-brother/ のデータから data/ 以下を生成する。
"""
import json, glob, os, re, shutil, sys

SRC = os.path.expanduser("~/workspace/study-support-brother")
OUT = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(OUT, "data")

def w(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))

points = json.load(open(os.path.join(SRC, "points/points.json")))

catalog = []
seq = [0]
def next_id():
    seq[0] += 1
    return "s%04d" % seq[0]

# ---------- 過去問チェッカー：正答キー ----------
# 近畿大学（entries形式）
for f in sorted(glob.glob(os.path.join(SRC, "answer-keys/kindai-*.json"))):
    d = json.load(open(f))
    uni = d.get("university", "近畿大学")
    for e in d.get("entries", []):
        sid = next_id()
        pkey = None
        if e.get("examDate"):
            prefix = "k" if "公募" in (e.get("examType") or "") or "推薦" in (e.get("examType") or "") else "kg"
            cand = "%s%s-%s-%s" % (prefix, e.get("year"), e.get("subject"), e.get("examDate"))
            if cand in points:
                pkey = cand
        catalog.append({
            "id": sid, "uni": uni, "examType": e.get("examType"), "year": e.get("year"),
            "subject": e.get("subject"), "examDate": e.get("examDate"),
            "count": len(e.get("answers", [])), "pointsKey": pkey,
            "selfMade": "自作" in (d.get("answerKeySource") or ""),
        })
        w(os.path.join(DATA, "keys", sid + ".json"),
          {"answers": e.get("answers", []), "notes": e.get("notes")})

# 大阪工業大学（1ファイル1セット形式）
SUBJ_EN = {"english": "english", "japanese": "japanese", "math": "math", "science-chem": "chem"}
for f in sorted(glob.glob(os.path.join(SRC, "answer-keys/oit-*.json"))):
    base = os.path.basename(f)[:-5]
    m = re.match(r"oit-(\d+)-(ippan-(a1|a2|b|d)|koubo)-(.+)$", base)
    d = json.load(open(f))
    sid = next_id()
    pkey = None
    if m:
        year, _, slot, subj = m.group(1), m.group(2), m.group(3) or "koubo", m.group(4)
        if m.group(2) == "koubo":
            slot = "koubo"
        en = SUBJ_EN.get(subj)
        if en:
            prefix = "oc" if en == "chem" else "o"
            cand = "%s%s-%s-%s" % (prefix, year, slot, en)
            if cand in points:
                pkey = cand
    subj_en = SUBJ_EN.get(m.group(4)) if m else None
    catalog.append({
        "id": sid, "uni": "大阪工業大学", "examType": d.get("examType"), "year": d.get("year"),
        "subject": d.get("subject"), "examDate": None,
        "count": len(d.get("answers", [])), "pointsKey": pkey,
        "selfMade": False,
        "matchKey": ("oit-%s-%s-%s" % (slot, year, subj_en)) if (m and subj_en) else None,
    })
    w(os.path.join(DATA, "keys", sid + ".json"),
      {"answers": d.get("answers", []), "notes": d.get("notes")})

# 新大学（1ファイル1セット形式、大工大と同型）
NEW_UNI = {"setsunan": "摂南大学", "ryukoku": "龍谷大学", "kobegakuin": "神戸学院大学",
           "konan": "甲南大学", "kyotosangyo": "京都産業大学", "otemon": "追手門学院大学",
           "momoyama": "桃山学院大学", "kobepharma": "神戸薬科大学",
           "osakaikayaku": "大阪医科薬科大学", "kyotoyaku": "京都薬科大学",
           "osakasangyo": "大阪産業大学", "yamato": "大和大学",
           "kyototachibana": "京都橘大学", "kyotosentan": "京都先端科学大学"}

def points_cand(prefix, rest, short_rest):
    if prefix == "setsunan":
        return "s" + short_rest
    if prefix == "ryukoku":
        return "ryu" + rest
    if prefix == "kobegakuin":
        return "kgu" + short_rest
    if prefix == "konan":
        return "konan" + short_rest
    if prefix == "kyotosangyo":
        return "ksu" + short_rest
    if prefix == "otemon":
        return "otm" + short_rest
    if prefix == "momoyama":
        return "mom" + short_rest
    if prefix == "kobepharma":
        return "kp" + short_rest.replace("-english", "-eng")
    if prefix == "osakaikayaku":
        return "omp" + short_rest
    if prefix == "kyotoyaku":
        return "kyp" + short_rest
    if prefix == "osakasangyo":
        return "osu" + short_rest.replace("-english", "-eng")
    if prefix == "yamato":
        return "ymt" + short_rest.replace("-english", "-eng")
    if prefix == "kyototachibana":
        return "ktb" + short_rest.replace("-english", "-eng")
    if prefix == "kyotosentan":
        return "kst" + rest.replace("-ippan-", "-zenki-").replace("-english", "-eng")
    return None

for prefix, default_uni in NEW_UNI.items():
    for f in sorted(glob.glob(os.path.join(SRC, "answer-keys/%s-*.json" % prefix))):
        base = os.path.basename(f)[:-5]
        rest = base[len(prefix) + 1:]  # 例: 2025-ippan-zenki-day1-english
        d = json.load(open(f))
        sid = next_id()
        # pointsKey候補：接頭辞＋（ippan- を除いた）残り
        short_rest = rest.replace("-ippan-", "-")
        cand = points_cand(prefix, rest, short_rest)
        pkey = cand if cand in points else None
        # examDate：龍谷はファイル名の YYYYMMDD を変換（解説マッチング用）
        exam_date = None
        if prefix == "ryukoku":
            md = re.search(r"(\d{4})(\d{2})(\d{2})", base)
            if md:
                exam_date = "%s-%s-%s" % (md.group(1), md.group(2), md.group(3))
        catalog.append({
            "id": sid, "uni": d.get("university") or default_uni,
            "examType": d.get("examType"), "year": d.get("year"),
            "subject": d.get("subject"), "examDate": exam_date,
            "count": len(d.get("answers", [])), "pointsKey": pkey,
            "selfMade": "自作" in (d.get("answerKeySource") or ""),
        })
        w(os.path.join(DATA, "keys", sid + ".json"),
          {"answers": d.get("answers", []), "notes": d.get("notes")})

w(os.path.join(DATA, "catalog.json"), catalog)
w(os.path.join(DATA, "points.json"), points)
n_points = sum(1 for c in catalog if c["pointsKey"])
print("checker sets:", len(catalog), "with points:", n_points)

# ---------- 解説 ----------
expl_index = []
set_by_key = {}
for c in catalog:
    if c["examDate"]:
        set_by_key[(c["uni"], c["subject"], c["examDate"])] = c["id"]
    if c.get("matchKey"):
        set_by_key[c["matchKey"]] = c["id"]
EXPL_SUBJ = {"chem": "chem", "eng": "english", "jpn": "japanese", "math": "math"}
for f in sorted(glob.glob(os.path.join(SRC, "explanations/*.json"))):
    d = json.load(open(f))
    stem = os.path.basename(f)[:-5]
    matched = set_by_key.get((d.get("university"), d.get("subject"), d.get("examDate")))
    if not matched:
        mo = re.match(r"oit-([a-z]+)-(\d{4})(?:ippan-(a1|a2|b|d)|.*?(koubo))", stem)
        if mo:
            slot = mo.group(3) or "koubo"
            matched = set_by_key.get("oit-%s-%s-%s" % (slot, mo.group(2), EXPL_SUBJ.get(mo.group(1))))
    if not matched:
        md = re.search(r"(\d{4})(\d{2})(\d{2})", stem)
        if md:
            matched = set_by_key.get((d.get("university"), d.get("subject"),
                                      "%s-%s-%s" % (md.group(1), md.group(2), md.group(3))))
    items = d.get("items", [])
    entry = {
        "id": stem, "uni": d.get("university"), "examType": d.get("examType"),
        "subject": d.get("subject"), "examDate": d.get("examDate"),
        "count": len(items),
        "nullCount": sum(1 for i in items if not i.get("explanation")),
        "setId": matched,
    }
    expl_index.append(entry)
    w(os.path.join(DATA, "expl", stem + ".json"), {"items": items})
w(os.path.join(DATA, "expl-index.json"), expl_index)
print("explanation sets:", len(expl_index), "matched to checker:", sum(1 for e in expl_index if e["setId"]))

# ---------- ドリル ----------
drills = []
def uni_of(fid):
    """ドリルの対象大学を判定（両方／近畿大学／大阪工業大学）。"""
    if "kindai" in fid:
        return "近畿大学"
    if "oit" in fid or "backyears" in fid:
        return "大阪工業大学"
    if fid in ("cloze-drills", "order-drills"):
        return "近畿大学"  # 近大2026公募分
    if fid == "order-drills-ippan":
        return "大阪工業大学"
    return "両方"

def add_drill(file, title, subject, group):
    os.makedirs(os.path.join(DATA, "drills"), exist_ok=True)
    os.makedirs(os.path.join(DATA, "ref"), exist_ok=True)
    d = json.load(open(file))
    if "items" in d:
        mode, n = "quiz", len(d["items"])
    elif "cards" in d:
        mode, n = "cards", len(d["cards"])
    elif "drills" in d:
        mode, n = "reveal", len(d["drills"])
    elif "points" in d:
        mode, n = "points", len(d["points"])
    else:
        return
    fid = os.path.basename(file)[:-5]
    shutil.copy(file, os.path.join(DATA, "drills", fid + ".json"))
    drills.append({"id": fid, "title": title, "subject": subject, "group": group, "mode": mode, "count": n, "uni": uni_of(fid)})

SD = os.path.join(SRC, "subject-drills"); ED = os.path.join(SRC, "eng-drills")
add_drill(f"{SD}/math-basic-drills.json", "数学 基本ドリル", "数学", "数学ドリル")
add_drill(f"{SD}/math-drills.json", "数学 標準ドリル", "数学", "数学ドリル")
add_drill(f"{SD}/math-advanced-drills.json", "数学 応用ドリル", "数学", "数学ドリル")
add_drill(f"{SD}/math3c-basic-drills.json", "数学III・C 基本ドリル", "数学", "数学ドリル")
add_drill(f"{SD}/math3c-advanced-drills.json", "数学III・C 応用ドリル", "数学", "数学ドリル")
add_drill(f"{SD}/chem-drills.json", "化学 標準ドリル", "化学", "化学ドリル")
add_drill(f"{SD}/chem-advanced-drills.json", "化学 応用ドリル", "化学", "化学ドリル")
add_drill(f"{SD}/chem-cards.json", "化学 用語カード", "化学", "化学ドリル")
add_drill(f"{SD}/jpn-drills.json", "国語ドリル", "国語", "国語ドリル")
add_drill(f"{ED}/eng-basic-grammar.json", "英語 基本文法ドリル", "英語", "英語ドリル")
add_drill(f"{ED}/grammar-points.json", "英語 文法ワンポイント", "英語", "英語ドリル")
add_drill(f"{ED}/vocab-cards.json", "英単語・熟語カード", "英語", "英語ドリル")
add_drill(f"{ED}/vocab-cards-ippan.json", "英単語・熟語カード（一般）", "英語", "英語ドリル")
add_drill(f"{ED}/vocab-cards-extra.json", "英単語・熟語カード（追加）", "英語", "英語ドリル")
add_drill(f"{SD}/daily-2026-12-02-math-trig-basic.json", "毎日の問題シート 12/2 数学・三角関数", "数学", "毎日の問題シート")
add_drill(f"{ED}/daily-2026-12-03-eng-phrasal.json", "毎日の問題シート 12/3 英語・句動詞", "英語", "毎日の問題シート")
add_drill(f"{SD}/daily-2026-12-04-chem-equilibrium.json", "毎日の問題シート 12/4 化学・化学平衡", "化学", "毎日の問題シート")
add_drill(f"{SD}/daily-2026-12-05-math-sequence-standard.json", "毎日の問題シート 12/5 数学・数列", "数学", "毎日の問題シート")
add_drill(f"{ED}/daily-2026-12-06-eng-tense.json", "毎日の問題シート 12/6 英語・時制", "英語", "毎日の問題シート")
add_drill(f"{SD}/daily-2026-12-07-chem-redox.json", "毎日の問題シート 12/7 化学・酸化還元", "化学", "毎日の問題シート")
add_drill(f"{SD}/daily-2026-12-08-math-calculus-advanced.json", "毎日の問題シート 12/8 数学・微分・積分", "数学", "毎日の問題シート")
add_drill(f"{ED}/daily-2026-12-09-eng-relative.json", "毎日の問題シート 12/9 英語・関係詞", "英語", "毎日の問題シート")
add_drill(f"{SD}/daily-2026-12-10-chem-organic.json", "毎日の問題シート 12/10 化学・有機化学", "化学", "毎日の問題シート")
add_drill(f"{SD}/daily-2026-12-11-math-probability-basic.json", "毎日の問題シート 12/11 数学・場合の数と確率", "数学", "毎日の問題シート")
add_drill(f"{ED}/daily-2026-12-12-eng-infinitive-gerund.json", "毎日の問題シート 12/12 英語・不定詞と動名詞", "英語", "毎日の問題シート")
add_drill(f"{SD}/daily-2026-12-13-chem-acid-base.json", "毎日の問題シート 12/13 化学・酸と塩基", "化学", "毎日の問題シート")
add_drill(f"{SD}/daily-2026-12-14-math-vector-standard.json", "毎日の問題シート 12/14 数学・ベクトル", "数学", "毎日の問題シート")
add_drill(f"{ED}/daily-2026-12-15-eng-comparison.json", "毎日の問題シート 12/15 英語・比較", "英語", "毎日の問題シート")
add_drill(f"{SD}/daily-2026-12-16-chem-solution.json", "毎日の問題シート 12/16 化学・溶液の性質", "化学", "毎日の問題シート")
add_drill(f"{SD}/daily-2026-12-17-math-geometry-advanced.json", "毎日の問題シート 12/17 数学・図形と方程式", "数学", "毎日の問題シート")
add_drill(f"{ED}/daily-2026-12-18-eng-auxiliary-subjunctive.json", "毎日の問題シート 12/18 英語・助動詞と仮定法", "英語", "毎日の問題シート")
add_drill(f"{SD}/daily-2026-12-19-chem-electrochem.json", "毎日の問題シート 12/19 化学・電池・電気分解", "化学", "毎日の問題シート")
add_drill(f"{SD}/daily-2026-12-20-math-exponent-log-basic.json", "毎日の問題シート 12/20 数学・指数・対数", "数学", "毎日の問題シート")
add_drill(f"{ED}/daily-2026-12-21-eng-passive-participle.json", "毎日の問題シート 12/21 英語・受動態と分詞", "英語", "毎日の問題シート")
add_drill(f"{SD}/daily-2026-12-22-chem-inorganic-separation.json", "毎日の問題シート 12/22 化学・無機化学・沈殿と分離", "化学", "毎日の問題シート")
add_drill(f"{SD}/daily-2026-12-23-math-quadratic-standard.json", "毎日の問題シート 12/23 数学・二次関数と方程式・不等式", "数学", "毎日の問題シート")
add_drill(f"{ED}/daily-2026-12-24-eng-preposition-conjunction.json", "毎日の問題シート 12/24 英語・前置詞と接続詞", "英語", "毎日の問題シート")
add_drill(f"{SD}/daily-2026-12-25-chem-gas-thermo-kinetics.json", "毎日の問題シート 12/25 化学・気体・熱化学・反応速度", "化学", "毎日の問題シート")
add_drill(f"{SD}/daily-2026-12-26-math-complex-advanced.json", "毎日の問題シート 12/26 数学・複素数と複素数平面", "数学", "毎日の問題シート")
add_drill(f"{ED}/daily-2026-12-27-eng-pronoun-article.json", "毎日の問題シート 12/27 英語・代名詞と冠詞", "英語", "毎日の問題シート")
add_drill(f"{SD}/daily-2026-12-28-chem-crystal-colloid.json", "毎日の問題シート 12/28 化学・結晶構造とコロイド", "化学", "毎日の問題シート")
add_drill(f"{SD}/daily-2026-12-29-math-data-basic.json", "毎日の問題シート 12/29 数学・データの分析", "数学", "毎日の問題シート")
add_drill(f"{ED}/daily-2026-12-30-eng-sentence-question.json", "毎日の問題シート 12/30 英語・文型と疑問・否定", "英語", "毎日の問題シート")
add_drill(f"{SD}/daily-2026-12-31-chem-polymer-biochem.json", "毎日の問題シート 12/31 化学・高分子化合物と生体関連物質", "化学", "毎日の問題シート")
add_drill(f"{SD}/daily-2027-01-01-math-integer-standard.json", "毎日の問題シート 1/1 数学・整数の性質", "数学", "毎日の問題シート")
add_drill(f"{ED}/daily-2027-01-02-eng-adjective-adverb.json", "毎日の問題シート 1/2 英語・形容詞・副詞と語順", "英語", "毎日の問題シート")
# 英語：年度別ドリル（穴埋め・並べ替え・長文）は drills[] 形式
for f in sorted(glob.glob(f"{ED}/cloze-drills*.json")) + sorted(glob.glob(f"{ED}/order-drills*.json")) + sorted(glob.glob(f"{ED}/reading-drills*.json")):
    stem = os.path.basename(f)[:-5]
    kind = "穴埋め" if stem.startswith("cloze") else ("並べ替え" if stem.startswith("order") else "長文")
    add_drill(f, f"英語 {kind}ドリル（{stem.split('-')[-1]}）", "英語", "英語ドリル（年度別）")
w(os.path.join(DATA, "drills-index.json"), drills)
print("drills:", len(drills))

# ---------- 参考資料 ----------
refs = []
for f in sorted(glob.glob(os.path.join(SRC, "reference/*.json"))):
    fid = os.path.basename(f)[:-5]
    shutil.copy(f, os.path.join(DATA, "ref", fid + ".json"))
    d = json.load(open(f))
    REF_UNI = [("kindai", "近畿大学"), ("oit", "大阪工業大学"), ("setsunan", "摂南大学"),
               ("ryukoku", "龍谷大学"), ("kobegakuin", "神戸学院大学"), ("konan", "甲南大学"),
               ("kyotosangyo", "京都産業大学"), ("otemon", "追手門学院大学"),
               ("momoyama", "桃山学院大学"), ("kobepharma", "神戸薬科大学"),
               ("osakaikayaku", "大阪医科薬科大学"), ("kyotoyaku", "京都薬科大学"),
               ("osakaotani", "大阪大谷大学"), ("osakasangyo", "大阪産業大学"),
               ("yamato", "大和大学"), ("kyototachibana", "京都橘大学"),
               ("kyotosentan", "京都先端科学大学")]
    ref_uni = next((u for k, u in REF_UNI if k in fid), None)
    REF_SUBJ = [("-eng-freq", "英語"), ("-math2-freq", "数学"), ("-math-freq", "数学"),
                ("-chem-freq", "化学"), ("-phys-freq", "物理"), ("-bio-freq", "生物"),
                ("-jpn-freq", "国語")]
    ref_subj = next((s for k, s in REF_SUBJ if fid.endswith(k)), "総合" if "freq" in fid else None)
    refs.append({"id": fid, "title": d.get("title"),
                 "sections": len(d.get("sections", [])),
                 "items": sum(len(s.get("items", [])) for s in d.get("sections", [])),
                 "freq": "freq" in fid, "uni": ref_uni, "subject": ref_subj})
w(os.path.join(DATA, "ref-index.json"), refs)
print("refs:", len(refs))

# ---------- 英語 やさしい解説 ----------
enh_index = []
for f in sorted(glob.glob(os.path.join(SRC, "eng-enhanced/*.json"))):
    d = json.load(open(f))
    stem = os.path.basename(f)[:-5]
    items = d.get("items", [])
    enh_index.append({
        "id": stem, "uni": d.get("university"), "examType": d.get("examType"),
        "subject": d.get("subject"), "examDate": d.get("examDate"),
        "count": len(items),
    })
    w(os.path.join(DATA, "enh", stem + ".json"), {"items": items})
enh_index.sort(key=lambda e: (e["uni"] or "", e["examDate"] or ""))
w(os.path.join(DATA, "enh-index.json"), enh_index)
print("enhanced:", len(enh_index), "sets,", sum(e["count"] for e in enh_index), "items")

# ---------- 大学まとめ ----------
def uni_counts(uni):
    return {
        "checker": sum(1 for c in catalog if c["uni"] == uni),
        "expl": sum(1 for e in expl_index if e["uni"] == uni),
    }

UNIVERSITIES = [
    {"name": "近畿大学", "faculty": "薬学部 医療薬学科（6年制）＋創薬科学科（4年制）",
     "subjects": "英語＋数学（①/②）＋理科1科目選択。全問マーク式。"},
    {"name": "大阪工業大学", "faculty": "工学部 応用化学科",
     "subjects": "英語必須＋数学・国語・理科から2教科選択。"},
    {"name": "摂南大学", "faculty": "薬学部 薬学科（6年制のみ）／理工学部",
     "subjects": "一般（薬）＝英語＋数学②（数IIIなし）＋化学/生物から1。2026年度から全科目オールマーク。"},
    {"name": "神戸学院大学", "faculty": "薬学部 薬学科（6年制のみ）",
     "subjects": "一般（薬）＝英語＋化学（固定）＋数学（I・II・Aのみ）。各150点。"},
    {"name": "龍谷大学", "faculty": "先端理工学部 応用化学課程（2027年4月に理工学部へ名称変更予定）",
     "subjects": "英語＋数学＋理科（物理/化学から1）。英語・理科はマーク式、数学のみ記述式。"},
    {"name": "甲南大学", "faculty": "理工学部 物質化学科／フロンティアサイエンス学部 生命化学科",
     "subjects": "英語＋数学＋理科（物理/化学/生物から1）。数学・理科は記述含む。英語（マーク式）のみ収録。"},
    {"name": "京都産業大学", "faculty": "理学部（数理科学科・物理科学科・宇宙物理・気象学科）／情報理工学部 情報理工学科／生命科学部（先端生命科学科・産業生命科学科）",
     "subjects": "英語は全学部共通・マーク式。数学・理科は記述式（構成記録のみ収録）。"},
    {"name": "追手門学院大学", "faculty": "理工学部（数理・データサイエンス学科・機械工学科・電気電子工学科・情報工学科、2025年4月新設）",
     "subjects": "英語＋数学＋理科1科目（物理/化学/生物）。全科目マークシート方式。"},
    {"name": "桃山学院大学", "faculty": "工学部 工学科（機械システム／電気電子システム／都市デザイン工学の3専攻、2026年4月開設）",
     "subjects": "数学②＋英語＋理科（物理または化学）。全問マークシート方式。英語は公式非公表のため未収録。"},
    {"name": "神戸薬科大学", "faculty": "薬学部 薬学科（6年制のみ）",
     "subjects": "A日程＝数学＋化学（必須）＋英語。数IIIなし。化学は記述式（構成記録のみ）。"},
    {"name": "大阪医科薬科大学", "faculty": "薬学部 薬学科（6年制のみ）",
     "subjects": "一般A＝理科（化学/生物）＋数学＋英語。数IIIなし。英語・化学は記述式中心（構成記録のみ）。"},
    {"name": "京都薬科大学", "faculty": "薬学部 薬学科（6年制のみ）",
     "subjects": "前期＝数学・化学・英語 各200点。数IIIなし。英語は問題文が非公開。"},
    {"name": "大阪大谷大学", "faculty": "薬学部 薬学科（6年制のみ）",
     "subjects": "前期スタンダード方式＝英語100＋化学150＋数学100。全科目マーク式。",
     "statusNote": "未収録（過去問の公開なし。収録には東進ログインまたは赤本の購入が必要）。傾向まとめは公式「入試攻略」に基づく参考情報のみ"},
    {"name": "兵庫医科大学", "faculty": "薬学部 医療薬学科（6年制のみ）",
     "subjects": "前期A＝外国語100＋数学100＋理科200。",
     "statusNote": "未収録（過去問の公開なし。収録には東進ログインが必要）"},
    {"name": "大阪産業大学", "faculty": "システム工学部（2025年4月に旧工学部を再編）",
     "subjects": "一般＝英語＋数学＋理科1科目。2026年度分のみ公式公開。"},
    {"name": "大阪電気通信大学", "faculty": "工学部・情報通信工学部",
     "subjects": "数学150＋理科1（物理/化学）100＋英語100。",
     "statusNote": "未収録（過去問は請求制。収録には資料請求または東進ログインが必要）"},
    {"name": "京都先端科学大学", "faculty": "工学部 機械電気システム工学科／バイオ環境学部",
     "subjects": "工学部＝英語・数学・物理必須。収録分は2022年度の公式「解答例」のみ（問題冊子は未公開のため、問題と併用が前提）。"},
    {"name": "大和大学", "faculty": "理工学部 理工学科（応用化学専攻あり）",
     "subjects": "数学200（数III含む）＋理科150＋英語200。"},
    {"name": "京都橘大学", "faculty": "工学部（情報工学科・ロボティクス学科）",
     "subjects": "数学＋英語＋選択1科目。"},
    {"name": "姫路獨協大学", "faculty": "薬学部 医療薬学科（6年制）だった",
     "subjects": "―",
     "statusNote": "対象外（2025年度から募集停止のため受験不可）"},
]
unis_out = []
for u in UNIVERSITIES:
    row = dict(u)
    if "statusNote" not in row:
        row.update(uni_counts(u["name"]))
    unis_out.append(row)
w(os.path.join(DATA, "universities.json"), unis_out)
print("universities:", len(unis_out))

# ---------- 一般入試日程（正本は brother 側 exam-schedules.json） ----------
_sch = os.path.join(SRC, "exam-schedules.json")
if os.path.exists(_sch):
    shutil.copy(_sch, os.path.join(DATA, "exam-schedules.json"))
    print("exam-schedules copied")

# ---------- 印刷PDF・画像 ----------
os.makedirs(os.path.join(OUT, "print"), exist_ok=True)
for f in glob.glob(os.path.join(SRC, "print-pdfs/*.pdf")):
    shutil.copy(f, os.path.join(OUT, "print", os.path.basename(f)))
os.makedirs(os.path.join(OUT, "img"), exist_ok=True)
shutil.copy(os.path.join(SRC, "dokusuica-mascot.png"), os.path.join(OUT, "img/dokusuica.png"))
for name in ["doku-laughing.png", "doku-surprised.png", "doku-crying.png", "doku-cheering.png", "doku-reading.png",
             "doku-eating.png", "doku-jumping.png", "doku-music.png", "doku-running.png", "doku-sleeping.png",
             "doku-snack.png", "doku-stretch.png", "doku-studying.png", "doku-thinking.png", "doku-walking.png"]:
    src = os.path.join(SRC, "poses", name)
    if os.path.exists(src):
        shutil.copy(src, os.path.join(OUT, "img", name))
print("pdfs:", len(glob.glob(os.path.join(OUT, "print/*.pdf"))))
print("done")

# ---------- 大学別 単語リスト・暗記カードデッキ ----------
import runpy
runpy.run_path(os.path.join(OUT, "build_vocab_decks.py"), run_name="__main__")
