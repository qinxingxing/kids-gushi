#!/usr/bin/env python3
"""
部编版小学语文大纲古诗词（112首）批量转换与导入脚本
用法：
  1. 仅同步 poems.json 到 poems-fallback.js（支持直接双击 index.html 打开）：
     python scripts/import_poems.py --sync-fallback

  2. 从文本文件批量导入新古诗到 poems.json（并自动同步 poems-fallback.js）：
     python scripts/import_poems.py scripts/sample_grade2.txt

输入文本格式示例（多首诗之间用 --- 分隔）：
  title: 村居
  dynasty: 清
  author: 高鼎
  grade: 二年级
  tags: 启蒙精选,二年级
  illustration: spring
  explanation: 早春二月，小草长出嫩芽，黄莺在天上飞……
  body:
  草长[zhǎng]莺飞二月天，
  拂堤杨柳醉春烟。
  儿童散学归来早，
  忙趁东风放纸鸢。
  ---
提示：方括号 [zhǎng] 可选，用于强制指定古诗中的多音字读音；未标注的字自动查本地拼音库。
"""

import json
import os
import re
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
POEMS_JSON = ROOT_DIR / "poems.json"
FALLBACK_JS = ROOT_DIR / "poems-fallback.js"
PINYIN_JS = ROOT_DIR / "js" / "pinyin-dict.js"

PUNCTUATION = set("，。！？、；：“”‘’（）《》〈〉【】…—,.!?;:'\"()[]- ")


def load_offline_pinyin_dict() -> dict[str, str]:
    """从 js/pinyin-dict.js 提取离线单字默认拼音字典（零外部依赖）。"""
    text = PINYIN_JS.read_text(encoding="utf-8")
    mapping: dict[str, str] = {}
    for match in re.finditer(r'"(.)":\s*"([^"]+)"', text):
        ch, raw_py = match.group(1), match.group(2)
        mapping[ch] = raw_py.split(",")[0].strip()
    return mapping


def try_pypinyin(char: str) -> str:
    try:
        from pypinyin import pinyin, Style  # type: ignore
        res = pinyin(char, style=Style.TONE, heteronym=False)
        if res and res[0]:
            return res[0][0]
    except Exception:
        pass
    return ""


def annotate_body(body_lines: list[str], offline_dict: dict[str, str]) -> tuple[list[list[dict]], list[str]]:
    """将正文文本转为逐字拼音结构，支持 行内[pinyin] 显式多音字覆盖。"""
    result_lines: list[list[dict]] = []
    missing_chars: list[str] = []

    for raw_line in body_lines:
        line = raw_line.strip()
        if not line:
            continue
        tokens: list[dict] = []
        i = 0
        while i < len(line):
            ch = line[i]
            if ch.isspace():
                i += 1
                continue

            override_py = ""
            if i + 1 < len(line) and line[i + 1] == "[":
                end_idx = line.find("]", i + 2)
                if end_idx != -1:
                    override_py = line[i + 2 : end_idx].strip()
                    i = end_idx
            if ch in PUNCTUATION:
                tokens.append({"char": ch, "pinyin": "", "isPunctuation": True})
            else:
                py = override_py or offline_dict.get(ch, "") or try_pypinyin(ch)
                if not py:
                    missing_chars.append(ch)
                tokens.append({"char": ch, "pinyin": py})
            i += 1

        if tokens:
            result_lines.append(tokens)

    return result_lines, missing_chars


def slugify_id(title: str, existing_ids: set[str]) -> str:
    base = re.sub(r"[^a-zA-Z0-9\u4e00-\u9fff]+", "-", title).strip("-").lower()
    if not base:
        base = "poem"
    candidate = base
    idx = 2
    while candidate in existing_ids:
        candidate = f"{base}-{idx}"
        idx += 1
    existing_ids.add(candidate)
    return candidate


def parse_txt_blocks(txt_path: Path) -> list[dict]:
    content = txt_path.read_text(encoding="utf-8")
    blocks = [b.strip() for b in content.split("---") if b.strip()]
    parsed = []
    for block in blocks:
        lines = block.splitlines()
        meta: dict[str, str] = {}
        body_lines: list[str] = []
        in_body = False
        for line in lines:
            if not in_body:
                if line.strip().lower() == "body:":
                    in_body = True
                    continue
                if ":" in line:
                    k, v = line.split(":", 1)
                    meta[k.strip().lower()] = v.strip()
            else:
                body_lines.append(line)
        if meta.get("title") and body_lines:
            meta["_body_lines"] = body_lines  # type: ignore
            parsed.append(meta)
    return parsed


def sync_fallback_js(data: dict) -> None:
    js_content = (
        "/* 由 scripts/import_poems.py 自动生成，用于在 file:// 协议下免服务器打开 index.html */\n"
        "window.__POEMS_FALLBACK__ = "
        + json.dumps(data, ensure_ascii=False, indent=2)
        + ";\n"
    )
    FALLBACK_JS.write_text(js_content, encoding="utf-8")


def main() -> int:
    data = json.loads(POEMS_JSON.read_text(encoding="utf-8"))
    if len(sys.argv) < 2 or sys.argv[1] == "--sync-fallback":
        sync_fallback_js(data)
        print(f"已同步 {len(data.get('poems', []))} 首古诗到 {FALLBACK_JS.name}")
        return 0

    input_path = Path(sys.argv[1])
    if not input_path.exists():
        print(f"找不到输入文件: {input_path}", file=sys.stderr)
        return 1

    offline_dict = load_offline_pinyin_dict()
    existing_ids = {p["id"] for p in data["poems"]}
    existing_keys = {(p["title"], p.get("author", "")) for p in data["poems"]}

    blocks = parse_txt_blocks(input_path)
    added = 0
    all_missing: set[str] = set()

    for b in blocks:
        title = b["title"]
        author = b.get("author", "佚名")
        if (title, author) in existing_keys:
            print(f"跳过已存在古诗: 《{title}》({author})")
            continue

        lines, missing = annotate_body(b["_body_lines"], offline_dict)  # type: ignore
        all_missing.update(missing)
        grade = b.get("grade", "二年级")
        tags = [t.strip() for t in b.get("tags", grade).split(",") if t.strip()]

        poem_obj = {
            "id": b.get("id") or slugify_id(title, existing_ids),
            "title": title,
            "dynasty": b.get("dynasty", ""),
            "author": author,
            "grade": grade,
            "tags": tags,
            "illustration": b.get("illustration", "spring"),
            "explanation": b.get("explanation", ""),
            "lines": lines,
        }
        data["poems"].append(poem_obj)
        existing_keys.add((title, author))
        added += 1

    POEMS_JSON.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    sync_fallback_js(data)
    print(f"成功导入 {added} 首古诗，当前总计 {len(data['poems'])} 首。")
    if all_missing:
        print(f"以下生僻字未在离线字典中找到，请检查并补全拼音: {''.join(sorted(all_missing))}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
