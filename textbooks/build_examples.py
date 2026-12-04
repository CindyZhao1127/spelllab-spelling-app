#!/usr/bin/env python3
"""生成内置「单词例句」包：textbooks/word-examples.json。

数据来源
- 项目自带教材句子（pep / 初中 / 北师大等），和孩子课本贴合，优先级最高。
- Tatoeba 英中对齐句库（https://tatoeba.org ，CC BY 2.0 FR），补足教材没有的词。
  构建时从以下三份官方周导出读取（不进仓库，避免塞进 27MB 原始数据）：
    https://downloads.tatoeba.org/exports/per_language/eng/eng_sentences.tsv.bz2
    https://downloads.tatoeba.org/exports/per_language/cmn/cmn_sentences.tsv.bz2
    https://downloads.tatoeba.org/exports/per_language/eng/eng-cmn_links.tsv.bz2
  默认从临时目录 C:/Users/zhaoj/AppData/Local/Temp/spelllab-tatoeba 读取，
  也可用命令行参数指定另一目录。

产物格式 spelllab.wordexamples.v1：
  {"format":..., "count":..., "source":..., "examples":{"apple":[["en","中文"],...]}}
  每个词最多 3 句。只收录六套内置词库里的单词，由 tools/build.py 内嵌进前端，
  不写进孩子档案和备份。应用内标注 Tatoeba / CC BY 2.0 来源。
"""
from __future__ import annotations

import bz2
import json
import os
import re
import sys
from collections import defaultdict
from pathlib import Path

try:
    from opencc import OpenCC
    _CC = OpenCC("t2s")   # Tatoeba 译文繁简混杂，统一转成简体给孩子看
except Exception:
    _CC = None

ROOT = Path(__file__).resolve().parents[1]
WB = ROOT / "textbooks" / "wordbank"
OUT = ROOT / "textbooks" / "word-examples.json"
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(
    "C:/Users/zhaoj/AppData/Local/Temp/spelllab-tatoeba"
)
PER_WORD = 3

TOKEN_RE = re.compile(r"[A-Za-z][A-Za-z'-]*")
ASCII_RE = re.compile(r"[A-Za-z0-9 ,.'?!\-]+")
BAD_RE = re.compile(r"\b(damn|shit|fuck|bitch|asshole|porn|sex)\b", re.I)
# 常见繁体字：Tatoeba 中文译文繁简混杂，含得多的排后面，优先给孩子看简体。
TRAD = set("體決預約應會這與從眾個們來時說話對開關後裡車馬鳥魚東西南北戰鬥運動開始親愛國點歲書")


def clean_text(s: str) -> str:
    return re.sub(r"\s+", " ", str(s or "")).strip()


def trad_count(s: str) -> int:
    return sum(1 for ch in s if ch in TRAD)


def load_tsv_bz2(name: str) -> dict[str, str]:
    """Tatoeba per_language 文件列顺序是 id<TAB>语言<TAB>文本。"""
    path = SRC / name
    if not path.is_file():
        raise SystemExit("缺少 Tatoeba 导出文件：%s（见脚本头部下载地址）" % path)
    out = {}
    with bz2.open(str(path), "rt", encoding="utf-8") as fh:
        for line in fh:
            parts = line.rstrip("\n").split("\t")
            if len(parts) >= 3:
                out[parts[0]] = parts[2]
    return out


def tatoeba_pairs() -> list[tuple[str, str]]:
    eng = load_tsv_bz2("eng_sentences.tsv.bz2")
    cmn = load_tsv_bz2("cmn_sentences.tsv.bz2")
    path = SRC / "eng-cmn_links.tsv.bz2"
    if not path.is_file():
        raise SystemExit("缺少英中链接文件：%s" % path)
    pairs = []
    with bz2.open(str(path), "rt", encoding="utf-8") as fh:
        for line in fh:
            parts = line.rstrip("\n").split("\t")
            if len(parts) < 2:
                continue
            en, zh = eng.get(parts[0]), cmn.get(parts[1])
            if not en or not zh:
                continue
            en, zh = clean_text(en), clean_text(zh)
            if _CC:
                zh = _CC.convert(zh)
            tokens = TOKEN_RE.findall(en)
            if not (3 <= len(tokens) <= 14) or len(en) > 95 or len(zh) > 55:
                continue
            if not ASCII_RE.fullmatch(en) or BAD_RE.search(en):
                continue
            if not re.search(r"[\u4e00-\u9fff]", zh):
                continue
            pairs.append((en, zh))
    # 简体优先、短句优先；同中文只留一条，避免 "There is an apple..." 刷屏
    pairs.sort(key=lambda p: (trad_count(p[1]), len(p[0]), p[0]))
    seen_cn, seen_en, out = set(), set(), []
    for en, zh in pairs:
        if en in seen_en or zh in seen_cn:
            continue
        seen_en.add(en)
        seen_cn.add(zh)
        out.append((en, zh))
    return out


def textbook_pairs() -> dict[str, list[tuple[str, str]]]:
    """教材句子最贴近课本，放在例句列表最前面。"""
    idx = defaultdict(list)
    files = list(ROOT.glob("textbooks/*.json")) + list(ROOT.glob("textbooks/source/*.json"))
    for path in files:
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            continue
        books = []
        if isinstance(data, dict):
            books = data.get("packs") or []
        elif isinstance(data, list):
            books = data
        for book in books:
            if not isinstance(book, dict):
                continue
            for unit in book.get("units") or []:
                for q in unit.get("sentences") or []:
                    if not isinstance(q, dict) or not q.get("en") or not q.get("cn"):
                        continue
                    en, zh = clean_text(q["en"]), clean_text(q["cn"])
                    for w in set(t.lower() for t in TOKEN_RE.findall(en)):
                        if len(idx[w]) < PER_WORD:
                            idx[w].append((en, zh))
    return idx


def main():
    targets = set()
    for path in WB.glob("*.json"):
        data = json.loads(path.read_text(encoding="utf-8"))
        for w in data.get("words") or []:
            if isinstance(w, list) and w and w[0]:
                targets.add(str(w[0]).lower())

    idx = defaultdict(list)
    for word, pairs in textbook_pairs().items():
        if word in targets:
            idx[word].extend(pairs)

    added = 0
    for en, zh in tatoeba_pairs():
        words = set(t.lower() for t in TOKEN_RE.findall(en))
        for word in words & targets:
            if len(idx[word]) >= PER_WORD:
                continue
            # 与教材/已收句子去重复
            if any(zh == old[1] for old in idx[word]):
                continue
            idx[word].append((en, zh))
            added += 1

    examples = {w: [[en, zh] for en, zh in idx[w][:PER_WORD]]
                for w in sorted(idx) if idx[w]}
    payload = {
        "format": "spelllab.wordexamples.v1",
        "count": len(examples),
        "source": "School textbooks + Tatoeba (CC BY 2.0 FR)",
        "examples": examples,
    }
    OUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
                   encoding="utf-8", newline="\n")
    total = sum(len(v) for v in examples.values())
    print("write %s: %d words / %d examples (%d from Tatoeba), %.1f KB" %
          (OUT, len(examples), total, added, OUT.stat().st_size / 1024))
    for key in ["primary", "junior", "gaokao", "cet4", "cet6", "itbiz"]:
        data = json.loads((WB / (key + ".json")).read_text(encoding="utf-8"))
        words = [str(w[0]).lower() for w in data["words"]]
        hit = sum(1 for w in words if w in examples)
        print("  %-8s %5.1f%% (%d/%d)" % (key, 100.0 * hit / len(words), hit, len(words)))
    for word in ["apple", "cancel", "beautiful", "travel"]:
        print("  %s -> %s" % (word, examples.get(word, [])[:2]))


if __name__ == "__main__":
    main()
