#!/usr/bin/env python3
"""大学別 単語リスト＆暗記カードデッキ生成スクリプト

data/ 内の既存データ（単語カード・頻出まとめ・解説）から、
  1) data/vocab-uni.json        … 大学別の英単語リスト（単語テスト用）
  2) data/drills/deck-*.json    … 大学別 暗記カードデッキ（頻出まとめ由来、全科目）
     ＋ data/drills-index.json へ deck-* エントリを付け直す
を生成する。build_data.py の最後から自動実行される（単体実行も可）。

【単語リストの出典と正直な制約】
- 単語カード（537枚）の大学帰属（uni: kindai/oit/both）
- 頻出まとめ（英語）の「言い換えペア」「括弧グロス」
- 過去問の解説・やさしい解説に明記された語句グロス（英単語（訳）／英単語 = 訳 の形）
訳はすべて収録データ内の記述からのみ取り、作らない。解説が構成記録のみの大学は
リストがほぼ空になる（その場合はテスト画面で「材料なし」と表示する設計）。
"""
import json, glob, os, re
from collections import defaultdict

BASE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(BASE, "data")
BROTHER = os.path.expanduser("~/workspace/study-support-brother")

ALL_UNIS = ["近畿大学", "大阪工業大学", "摂南大学", "龍谷大学", "神戸学院大学",
            "甲南大学", "京都産業大学", "追手門学院大学", "桃山学院大学", "神戸薬科大学",
            "大阪医科薬科大学", "京都薬科大学", "大阪大谷大学", "大阪産業大学", "大和大学",
            "京都橘大学", "京都先端科学大学"]

UNI_BY_PREFIX = [
    ("kindai", "近畿大学"), ("oit", "大阪工業大学"), ("setsunan", "摂南大学"),
    ("ryukoku", "龍谷大学"), ("kobegakuin", "神戸学院大学"), ("konan", "甲南大学"),
    ("kyotosangyo", "京都産業大学"), ("otemon", "追手門学院大学"),
    ("momoyama", "桃山学院大学"), ("kobepharma", "神戸薬科大学"),
    ("osakaikayaku", "大阪医科薬科大学"), ("kyotoyaku", "京都薬科大学"),
    ("osakaotani", "大阪大谷大学"), ("osakasangyo", "大阪産業大学"),
    ("yamato", "大和大学"), ("kyototachibana", "京都橘大学"),
    ("kyotosentan", "京都先端科学大学"),
]

def uni_of_file(name):
    for k, u in UNI_BY_PREFIX:
        if name.startswith(k):
            return u
    return None

def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)

def w(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))

# ---------- グロス抽出 ----------
JP = r"[ぁ-んァ-ヶ一-龥々]"
ENP = r"[A-Za-z][A-Za-z'’\- ]{0,40}?"
P_PAREN = re.compile(r"(" + ENP + r")（(" + JP + r"[^）]{0,28})）")
P_EQ = re.compile(r"(" + ENP + r")\s*=\s*(" + JP + r"[^。\n]{0,24})")
P_MEAN = re.compile(r"(" + ENP + r")\s*は「([^」]{1,24})」(?:という)?意味")
P_QUOTE = re.compile(r"「(" + JP + r"[^」]{0,24})」")

STOP_EN = {"i", "a", "an", "the", "it", "he", "she", "we", "they", "you", "this", "that",
           "is", "are", "was", "were", "be", "do", "does", "did", "have", "has", "had",
           "me", "my", "but", "if", "how", "why", "when", "what", "who", "which", "all",
           "one", "two", "too", "yet", "now", "no", "as", "its", "own", "few", "to",
           "up", "in", "on", "at", "by", "of", "for", "from", "with", "about", "so",
           "very", "just", "also", "than", "then", "there", "here", "not",
           "ing", "ed", "er", "est", "ly", "ies", "in-"}
BAD_PREFIX = ("the ", "a ", "an ", "to ", "as ", "when ", "if ", "how ", "while ",
              "since ", "after ", "before ", "because ", "in ", "on ", "at ", "of ", "for ")
POS_ONLY = {"形容詞", "名詞", "動詞", "副詞", "助詞", "接続詞", "代名詞", "前置詞"}
META_JA = ("を押さえる", "を選ぶ", "が入る", "を確認", "という形", "の形で", "を表す",
           "を指す", "のこと", "である", "にする", "になる")

def clean_en(s):
    s = s.strip().strip("・、。:：;；\"“”*＊").strip()
    return re.sub(r"\s+", " ", s)

def ok_en(s):
    if not s or len(s) > 32:
        return False
    if not re.fullmatch(r"[A-Za-z][A-Za-z'’\- ]*", s):
        return False
    words = s.split()
    if len(words) > 4:
        return False
    low = s.lower()
    if low in STOP_EN:
        return False
    if re.fullmatch(r"[IVX]+", s):
        return False
    if s.isupper():
        return False  # 略語・ラベル（PDF / NOT など）
    if any(low.startswith(p) for p in BAD_PREFIX):
        return False
    if len(s) <= 1:
        return False
    return True

def ok_ja(s, en):
    if not s:
        return False
    s = s.strip()
    if len(s) > 30 or len(s) < 2:
        return False
    if not re.search(JP, s):
        return False
    if "。" in s:
        return False
    if re.search(r"[A-Za-z]{3,}", s):
        return False
    if s in POS_ONLY:
        return False
    if any(m in s for m in META_JA):
        return False
    # 人名対策：単一語で頭大文字＋訳がカタカナのみ → 固有名詞の読みとみて除外
    if " " not in en and en[:1].isupper() and re.fullmatch(r"[ァ-ヶー・]+", s):
        return False
    return True

def extract_glosses(text):
    out = []
    for pat in (P_MEAN, P_PAREN, P_EQ):
        for m in pat.finditer(text):
            en, ja = clean_en(m.group(1)), m.group(2).strip().rstrip("、")
            if ok_en(en) and ok_ja(ja, en):
                out.append((en, ja))
    return out

# ---------- 単語リスト構築 ----------
def build_vocab():
    words = defaultdict(dict)  # uni -> norm -> {en, ja, srcs(set), ex}
    def add(uni, en, ja, src, ex=None):
        if not uni or not en:
            return
        key = en.lower()
        cur = words[uni].get(key)
        if cur is None:
            words[uni][key] = {"en": en, "ja": ja, "srcs": {src}, "ex": ex}
        else:
            cur["srcs"].add(src)
            if not cur["ja"] and ja:
                cur["ja"] = ja
            if not cur["ex"] and ex:
                cur["ex"] = ex

    # 1) 単語カード（大学帰属つき）
    for fid in ["vocab-cards", "vocab-cards-ippan", "vocab-cards-extra"]:
        d = load(os.path.join(DATA, "drills", fid + ".json"))
        for c in d.get("cards", []):
            unis = {"kindai": ["近畿大学"], "oit": ["大阪工業大学"],
                    "both": ["近畿大学", "大阪工業大学"]}.get(c.get("uni"), [])
            for u in unis:
                add(u, c["en"], c.get("ja"), "単語カード", c.get("example"))

    # 2) 頻出まとめ（英語）：言い換えペア＋グロス
    for f in sorted(glob.glob(os.path.join(DATA, "ref", "ref-*-eng-freq.json"))):
        uni = uni_of_file(os.path.basename(f).replace("ref-", ""))
        d = load(f)
        for s in d.get("sections", []):
            for it in s.get("items", []):
                term, body = it.get("term", ""), it.get("body", "")
                m = re.match(r"^(.+?)\s*=\s*(.+)$", term)
                jm = P_QUOTE.search(body)
                if m and jm and ok_ja(jm.group(1), clean_en(m.group(1))):
                    en = clean_en(m.group(1))
                    if ok_en(en):
                        add(uni, en, jm.group(1), "頻出まとめ")
                for en, ja in extract_glosses(term + " " + body):
                    add(uni, en, ja, "頻出まとめ")

    # 3) 解説・やさしい解説のグロス
    for folder, srcname in [("expl", "過去問の解説"), ("enh", "やさしい解説")]:
        for f in sorted(glob.glob(os.path.join(DATA, folder, "*.json"))):
            base = os.path.basename(f)
            uni = uni_of_file(base)
            if not uni or "eng" not in base:
                continue
            d = load(f)
            for it in d.get("items", []):
                texts = [it.get("explanation") or "", it.get("point") or "",
                         it.get("trap") or ""] + (it.get("steps") or [])
                for t in texts:
                    if not t:
                        continue
                    for en, ja in extract_glosses(t):
                        add(uni, en, ja, srcname)

    out = {}
    for uni in ALL_UNIS:
        ws = []
        for v in words.get(uni, {}).values():
            tier = 1 if (v["srcs"] & {"単語カード", "頻出まとめ"}) else 2
            row = {"en": v["en"], "ja": v["ja"],
                   "src": "・".join(sorted(v["srcs"])), "tier": tier}
            if v["ex"]:
                row["ex"] = v["ex"]
            ws.append(row)
        ws.sort(key=lambda r: (r["tier"], -len(r["src"].split("・")), r["en"].lower()))
        testable = sum(1 for r in ws if r["ja"])
        entry = {"total": len(ws), "testable": testable, "words": ws}
        if testable < 4:
            entry["note"] = "収録データ（過去問の解説・頻出まとめ）に単語の訳つき情報がほぼないため、この大学の単語テストはまだ作れません。"
        out[uni] = entry
    return {"universities": out}

# ---------- 暗記カードデッキ構築 ----------
GENERIC_DECKS = [
    ("ref-math-formulas", "数学", "数学 公式集 暗記カード"),
    ("ref-chem-formulas", "化学", "化学 公式・計算 暗記カード"),
    ("ref-jpn-idioms", "国語", "国語 慣用句 暗記カード"),
    ("ref-eng-expressions", "英語", "英語 表現集 暗記カード"),
    ("ref-eng-grammar", "英語", "英語 文法まとめ 暗記カード"),
]

def build_decks():
    ref_index = load(os.path.join(DATA, "ref-index.json"))
    decks_meta = []
    combined = {}

    def emit(deck_id, title, subject, group, uni, source_title, items):
        cards, seen = [], set()
        for it in items:
            front = (it.get("term") or "").strip()
            back = (it.get("body") or "").strip()
            if not front or not back or front in seen:
                continue
            seen.add(front)
            cards.append({"front": front, "back": back, "tag": subject})
        if not cards:
            return
        w(os.path.join(DATA, "drills", deck_id + ".json"), {"cards": cards})
        decks_meta.append({"id": deck_id, "title": title, "subject": subject,
                           "group": group, "mode": "cards", "count": len(cards), "uni": uni})
        combined[deck_id] = {"title": title, "uni": uni, "subject": subject,
                             "source": source_title, "cards": cards}

    # 大学別：頻出まとめ（全科目）→ デッキ
    for r in ref_index:
        if not r.get("freq") or not r.get("uni"):
            continue
        d = load(os.path.join(DATA, "ref", r["id"] + ".json"))
        items = [it for s in d.get("sections", []) for it in s.get("items", [])]
        deck_id = "deck-" + r["id"].replace("ref-", "")
        emit(deck_id, "%s %s 暗記カード（頻出まとめ）" % (r["uni"], r.get("subject") or "総合"),
             r.get("subject") or "総合", "大学別 暗記カード", r["uni"], d.get("title"), items)

    # 共通：公式集・慣用句・表現集・文法まとめ → デッキ
    for rid, subj, title in GENERIC_DECKS:
        d = load(os.path.join(DATA, "ref", rid + ".json"))
        items = [it for s in d.get("sections", []) for it in s.get("items", [])]
        emit("deck-" + rid.replace("ref-", ""), title, subj,
             "暗記カード（共通）", "両方", d.get("title"), items)

    # drills-index.json へ付け直し（既存の deck-* は一旦除去して冪等に）
    idx_path = os.path.join(DATA, "drills-index.json")
    idx = [d for d in load(idx_path) if not d["id"].startswith("deck-")]
    idx.extend(decks_meta)
    w(idx_path, idx)
    return combined, decks_meta

def main():
    vocab = build_vocab()
    w(os.path.join(DATA, "vocab-uni.json"), vocab)
    combined, decks_meta = build_decks()
    w(os.path.join(DATA, "decks-uni.json"), {"decks": combined})
    # Muse版移植用に正本側へもコピーを置く
    port_dir = os.path.join(BROTHER, "uni-vocab")
    os.makedirs(port_dir, exist_ok=True)
    w(os.path.join(port_dir, "vocab-uni.json"), vocab)
    w(os.path.join(port_dir, "decks-uni.json"), {"decks": combined})
    # 古い deck ファイルの残骸掃除
    live = {d["id"] for d in decks_meta}
    for f in glob.glob(os.path.join(DATA, "drills", "deck-*.json")):
        if os.path.basename(f)[:-5] not in live:
            os.remove(f)
    print("vocab-uni:")
    for uni in ALL_UNIS:
        e = vocab["universities"][uni]
        print("  %s: 全%d語 / テスト可（訳つき）%d語" % (uni, e["total"], e["testable"]))
    per_uni = defaultdict(int)
    for d in decks_meta:
        per_uni[d["uni"]] += d["count"]
    print("decks: %d decks, %d cards" % (len(decks_meta), sum(per_uni.values())))
    for uni in ALL_UNIS + ["両方"]:
        if per_uni.get(uni):
            print("  deck %s: %d枚" % (uni, per_uni[uni]))

if __name__ == "__main__":
    main()
