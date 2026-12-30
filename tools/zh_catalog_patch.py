#!/usr/bin/env python3
"""Дополнение i18n/zh-CN.json переводами, которых нет в апстриме.

Зачем: в апстримном i18n/zh-CN.json часть сообщений осталась на английском
(658 из 6957 на v3.3.3). Файл tools/zh_catalog_patch.json содержит готовые
переводы (message id -> текст). Скрипт идемпотентен: он трогает только те
ключи, у которых текущее сообщение ещё не содержит иероглифов, поэтому его
можно прогонять после каждой синхронизации с апстримом (read-tree затрёт
правку — скрипт вернёт её обратно).

Использование:
  python3 tools/zh_catalog_patch.py            # применить
  python3 tools/zh_catalog_patch.py --check    # только показать статистику
"""
import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ZH_PATH = ROOT / "app/assets/web/i18n/zh-CN.json"
EN_PATH = ROOT / "app/assets/web/i18n/en.json"
PATCH_PATH = ROOT / "tools/zh_catalog_patch.json"

CJK = re.compile(r"[\u4e00-\u9fff]")


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def dump(path, data):
    # тот же формат, что у апстримного файла: одна строка, ensure_ascii=True
    text = json.dumps(data, ensure_ascii=True, separators=(", ", ": "))
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="только статистика")
    args = ap.parse_args()

    zh = load(ZH_PATH)
    en = load(EN_PATH)
    patch = load(PATCH_PATH)

    applied = skipped_cjk = missing = 0
    for key, text in patch.items():
        if key not in zh:
            missing += 1
            continue
        cur = zh[key].get("message", "") if isinstance(zh[key], dict) else ""
        if CJK.search(cur or ""):
            skipped_cjk += 1
            continue
        if args.check:
            applied += 1
            continue
        zh[key]["message"] = text
        applied += 1

    if not args.check and applied:
        dump(ZH_PATH, zh)

    total = len(zh)
    left = sum(
        1
        for k, v in zh.items()
        if isinstance(v, dict) and not CJK.search(v.get("message", "") or "")
    )
    print(
        "patch=%d applied=%d skipped_already_zh=%d missing_key=%d | zh-CN entries=%d untranslated_left=%d"
        % (len(patch), applied, skipped_cjk, missing, total, left)
    )
    if missing:
        print("WARN: %d ключей патча отсутствуют в zh-CN.json" % missing, file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
