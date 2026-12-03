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
    refs.append({"id": fid, "title": d.get("title"),
                 "sections": len(d.get("sections", [])),
                 "items": sum(len(s.get("items", [])) for s in d.get("sections", [])),
                 "freq": "freq" in fid})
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
