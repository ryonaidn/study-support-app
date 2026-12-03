#!/usr/bin/env python3
"""横断検索インデックス生成: data/search-index.json
検索対象は本文データがあるものだけ（解説文・ドリル問題文・頻出まとめ/参考資料の項目）。
使い方: python3 build_search_index.py
"""
import json, os, glob

BASE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data")
entries = []

def flat(v):
    if v is None:
        return ""
    if isinstance(v, list):
        return " ".join(flat(x) for x in v)
    return str(v)

# 解説（問題番号・答え・解説文・ポイント）
expl_index = json.load(open(os.path.join(BASE, "expl-index.json"), encoding="utf-8"))
for meta in expl_index:
    path = os.path.join(BASE, "expl", meta["id"] + ".json")
    if not os.path.exists(path):
        continue
    data = json.load(open(path, encoding="utf-8"))
    for it in data.get("items", []):
        text = " ".join(x for x in [flat(it.get("point")), flat(it.get("explanation"))] if x).strip()
        if not text:
            continue
        entries.append({
            "t": "expl", "id": meta["id"], "setId": meta.get("setId"),
            "uni": meta.get("uni"), "year": meta.get("year"), "subject": meta.get("subject"),
            "label": f'{meta.get("uni")} {meta.get("examType") or ""} {meta.get("subject") or ""}'.strip(),
            "no": str(it.get("no")), "text": text,
        })

# ドリル（問題文・文・パッセージ）
drills_index = json.load(open(os.path.join(BASE, "drills-index.json"), encoding="utf-8"))
for meta in drills_index:
    path = os.path.join(BASE, "drills", meta["id"] + ".json")
    if not os.path.exists(path):
        continue
    data = json.load(open(path, encoding="utf-8"))
    items = data.get("items") or data.get("drills") or []
    for i, it in enumerate(items):
        text = " ".join(x for x in [flat(it.get("question")), flat(it.get("sentence")),
                                    flat(it.get("passage")), flat(it.get("explanation")),
                                    flat(it.get("reason"))] if x).strip()
        if not text:
            continue
        entries.append({
            "t": "drill", "id": meta["id"], "uni": meta.get("uni"), "subject": meta.get("subject"),
            "label": meta.get("title"), "no": str(i + 1), "text": text,
        })

# 参考資料・頻出まとめ（用語・本文）
ref_index = json.load(open(os.path.join(BASE, "ref-index.json"), encoding="utf-8"))
for meta in ref_index:
    path = os.path.join(BASE, "ref", meta["id"] + ".json")
    if not os.path.exists(path):
        continue
    data = json.load(open(path, encoding="utf-8"))
    for sec in data.get("sections", []):
        for it in sec.get("items", []):
            text = ((it.get("term") or "") + " " + (it.get("body") or "")).strip()
            if not text:
                continue
            entries.append({
                "t": "ref", "id": meta["id"], "freq": bool(meta.get("freq")),
                "uni": meta.get("uni"), "subject": None,
                "label": meta.get("title"), "no": it.get("term") or "", "text": text,
            })

out = os.path.join(BASE, "search-index.json")
with open(out, "w", encoding="utf-8") as f:
    json.dump(entries, f, ensure_ascii=False, separators=(",", ":"))
print(f"search-index.json: {len(entries)} entries, {os.path.getsize(out)/1e6:.1f} MB")
