"""生成内置英美音标词典：textbooks/word-phonetics.json。

来源与 build_word_details.py 相同（qwerty-learner，MIT 授权）：原始词库每条带
usphone / ukphone。这里按单词取一份英美音标，优先考试词库，去掉重复变体。
qwerty 源头缺音标的词条（主要是 IT/商务词汇）用 ECDICT（MIT 授权）的
phonetic 字段补全，抽取结果存于 source/ecdict-phonetics.json（只含词和音标，
小文件随仓库分发；66 MB 的 ecdict.csv 本身不进仓库）。
产物由 tools/build.py 内嵌进单文件 HTML，不写进存档，备份体积不变；
练习卡片上默认显示音标提示，跟随「朗读口音」选英式或美式，缺哪套回退另一套。

重新生成 ECDICT 补全数据（在下载 ecdict.csv 之后）：
    .venv/Scripts/python.exe textbooks/build_phonetics.py --extract-ecdict <path/to/ecdict.csv>
然后正常运行本脚本重建 word-phonetics.json。
"""
import argparse
import csv
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "textbooks" / "source" / "wordbank"
EXTRA = ROOT / "textbooks" / "source" / "ecdict-phonetics.json"
OUT = ROOT / "textbooks" / "word-phonetics.json"

# 与详细释义一致：考试词库在前，同词先取到的数据优先。
SOURCES = ["GaoKao_3500.json", "CET4_T.json", "CET6_T.json",
           "BEC_2_T.json", "BEC_3_T.json", "it-words.json"]

# ECDICT 的音标是旧式 DJ 记法，与 qwerty 的 IPA 风格不同；只做无损符号归一，
# 双元音也换成 IPA 写法，避免同一个音在卡片上出现两种长相。
_CHAR_MAP = {
    "ә": "ə", "є": "ɛ",             # 西里尔字母误入 → IPA
    "'": "ˈ", "´": "ˈ", "ˊ": "ˈ", "ʹ": "ˈ", "’": "ˈ",
    ".": "ˌ",                        # DJ 次重音
    ":": "ː",                        # 长音
    "‑": "-",                        # 不换行连字符
}
_DIPHTHONGS = [
    ("ei", "eɪ"), ("ai", "aɪ"), ("au", "aʊ"), ("ɔi", "ɔɪ"),
    ("əu", "əʊ"), ("iə", "ɪə"), ("uə", "ʊə"), ("ɛə", "eə"),
]


def clean(value):
    """取第一个音标变体；原始词里偶尔带 ';' 分隔的美英多个读法。"""
    text = str(value or "").strip()
    return text.split(";")[0].strip()


def to_ipa(value):
    text = clean(value).strip("/").strip()
    if not text:
        return ""
    for old, new in _CHAR_MAP.items():
        text = text.replace(old, new)
    for old, new in _DIPHTHONGS:
        text = text.replace(old, new)
    text = text.replace("ɒː", "ɔː")   # DJ 长音 ɒ: → IPA ɔː
    return text.strip()


def extract_ecdict(csv_path):
    """从 ECDICT 抽取音标，只取当前词典里英美音标都为空的词。"""
    if not OUT.is_file():
        raise SystemExit("请先运行一次本脚本生成 %s" % OUT)
    current = json.loads(OUT.read_text(encoding="utf-8")).get("phones", {})
    targets = {w for w, v in current.items() if not v.get("uk") and not v.get("us")}
    csv.field_size_limit(sys.maxsize)
    extra = {}
    with open(csv_path, encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle):
            key = str(row.get("word") or "").strip().lower().strip("(). ")
            if key not in targets or key in extra:
                continue
            ipa = to_ipa(row.get("phonetic"))
            if ipa:
                extra[key] = ipa
    EXTRA.write_text(json.dumps(dict(sorted(extra.items())), ensure_ascii=False,
                                separators=(",", ":")), encoding="utf-8")
    print("write %s: %d entries / %d targets, %.1f KB" %
          (EXTRA, len(extra), len(targets), EXTRA.stat().st_size / 1024))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--extract-ecdict", metavar="CSV",
                        help="从 ecdict.csv 重新抽取音标补全数据")
    args = parser.parse_args()
    if args.extract_ecdict:
        extract_ecdict(args.extract_ecdict)
        return

    phones = {}
    for name in SOURCES:
        path = SRC / name
        if not path.is_file():
            raise SystemExit("缺少音标源文件：%s" % path)
        for item in json.loads(path.read_text(encoding="utf-8")):
            key = str(item.get("name", "")).strip().lower().strip("(). ")
            if not key:
                continue
            rec = phones.setdefault(key, {})
            for src_key, dst_key in (("usphone", "us"), ("ukphone", "uk")):
                if not rec.get(dst_key):
                    value = clean(item.get(src_key))
                    if value:
                        rec[dst_key] = value

    extra = {}
    if EXTRA.is_file():
        extra = json.loads(EXTRA.read_text(encoding="utf-8"))
    added = 0
    for key, ipa in extra.items():
        rec = phones.get(key)
        if rec is not None and not rec.get("uk") and not rec.get("us"):
            rec["uk"] = ipa
            added += 1

    payload = {"format": "spelllab.phonetics.v1", "count": len(phones),
               "phones": dict(sorted(phones.items()))}
    OUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
                   encoding="utf-8")
    has_uk = sum(1 for v in phones.values() if v.get("uk"))
    has_us = sum(1 for v in phones.values() if v.get("us"))
    print("write %s: %d words (uk %d / us %d), %.1f KB; ECDICT filled %d" %
          (OUT, len(phones), has_uk, has_us, OUT.stat().st_size / 1024, added))
    for sample in ["cancel", "beautiful", "apple", "nice", "confirmation"]:
        if sample in phones:
            print("  %s -> %s" % (sample, phones[sample]))


if __name__ == "__main__":
    main()
