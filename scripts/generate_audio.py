#!/usr/bin/env python3
"""
离线 AI 拟真音频批量生成脚本（基于 edge-tts）
================================================
环境依赖：
  pip install edge-tts

运行命令：
  # 1. 为 poems.json 中的全部古诗生成整首音频、逐字时间戳，以及去重单字音频：
  python scripts/generate_audio.py

  # 2. 仅生成整首古诗音频（跳过单字音频）：
  python scripts/generate_audio.py --skip-chars

  # 3. 强制重新生成全部音频（忽略断点续传缓存）：
  python scripts/generate_audio.py --force

说明：
  - 默认音色 zh-CN-XiaoyiNeural（甜美自然童声/女声），可在下方 VOICE 一键切换为 zh-CN-XiaoxiaoNeural。
  - edge-tts 默认输出 24kHz 48kbps 单声道 MP3，体积小巧且清晰，适合直接打包进离线网页和安卓 APK。
  - 生成完成后会自动将 audioFile 与 timestamps 写回 poems.json，并同步更新 poems-fallback.js。
"""

import argparse
import asyncio
import hashlib
import json
import re
import sys
from pathlib import Path

try:
    import edge_tts
except ImportError:
    print("错误：未安装 edge-tts，请先运行：pip install edge-tts", file=sys.stderr)
    sys.exit(1)

# ==================== 可一键切换的合成配置 ====================
VOICE = "zh-CN-XiaoyiNeural"      # 备选温柔女声："zh-CN-XiaoxiaoNeural"
RATE = "-15%"                     # 适合 3-6 岁幼儿听读的放慢语速
# ============================================================

ROOT_DIR = Path(__file__).resolve().parent.parent
POEMS_JSON = ROOT_DIR / "poems.json"
FALLBACK_JS = ROOT_DIR / "poems-fallback.js"
POEMS_AUDIO_DIR = ROOT_DIR / "assets" / "audio" / "poems"
CHARS_AUDIO_DIR = ROOT_DIR / "assets" / "audio" / "chars"

CJK_RE = re.compile(r"[\u4e00-\u9fff]")

# 带声调拼音 -> 数字声调 ASCII（用于生成跨平台安全的单字文件名，如 少_shao3.mp3）
TONE_REVERSE = {
    "ā": ("a", 1), "á": ("a", 2), "ǎ": ("a", 3), "à": ("a", 4),
    "ō": ("o", 1), "ó": ("o", 2), "ǒ": ("o", 3), "ò": ("o", 4),
    "ē": ("e", 1), "é": ("e", 2), "ě": ("e", 3), "è": ("e", 4),
    "ī": ("i", 1), "í": ("i", 2), "ǐ": ("i", 3), "ì": ("i", 4),
    "ū": ("u", 1), "ú": ("u", 2), "ǔ": ("u", 3), "ù": ("u", 4),
    "ǖ": ("v", 1), "ǘ": ("v", 2), "ǚ": ("v", 3), "ǜ": ("v", 4),
    "ü": ("v", 0),
}


def pinyin_to_ascii_tone(py: str) -> str:
    """将带声调拼音（如 shǎo / lǜ）转为 ASCII+声调数字（如 shao3 / lv4）。"""
    tone = 5
    chars = []
    for ch in py.strip().lower():
        if ch in TONE_REVERSE:
            base, t = TONE_REVERSE[ch]
            chars.append(base)
            if t:
                tone = t
        else:
            chars.append(ch)
    base_str = "".join(chars)
    return f"{base_str}{tone}" if base_str else "unknown"


def extract_cjk(text: str) -> str:
    return "".join(CJK_RE.findall(text or ""))


def compute_poem_hash(poem: dict) -> str:
    body_text = "\n".join(
        "".join(tk["char"] for tk in line) for line in poem.get("lines", [])
    )
    payload = "|".join([
        VOICE,
        RATE,
        poem.get("title", ""),
        poem.get("dynasty", ""),
        poem.get("author", ""),
        body_text,
    ])
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:16]


def build_spoken_text_and_targets(poem: dict) -> tuple[str, str, list[dict]]:
    """
    构造「诗名 -> 朝代作者 -> 正文逐句」的朗读文本，并提取正文汉字目标序列。
    返回: (spoken_text, header_cjk, body_targets)
    """
    title = poem.get("title", "").strip()
    dynasty = poem.get("dynasty", "").strip()
    author = poem.get("author", "").strip()

    header_parts = [f"{title}。"]
    if dynasty and author:
        header_parts.append(f"{dynasty}，{author}。")
    elif author:
        header_parts.append(f"{author}。")
    header_text = "\n".join(header_parts)
    header_cjk = extract_cjk(header_text)

    body_lines_text = []
    body_targets = []
    for line_idx, line in enumerate(poem.get("lines", [])):
        line_str = "".join(tk["char"] for tk in line)
        body_lines_text.append(line_str)
        for char_idx, tk in enumerate(line):
            if tk.get("isPunctuation"):
                continue
            body_targets.append({
                "lineIndex": line_idx,
                "charIndex": char_idx,
                "char": tk["char"],
            })

    spoken_text = header_text + "\n" + "\n".join(body_lines_text)
    return spoken_text, header_cjk, body_targets


def align_boundaries_to_targets(
    boundaries: list[dict], header_cjk: str, body_targets: list[dict]
) -> list[dict]:
    """
    将 edge-tts 的 WordBoundary 事件对齐并均匀拆分为严格一一对应的单字时间戳。
    解决中文按词返回（如“明月”）及标点跳过问题。
    """
    # 1. 把所有 WordBoundary 拆成单字时间片（先不区分标题和正文）
    char_slices: list[dict] = []
    for ev in boundaries:
        cjk = extract_cjk(ev.get("text", ""))
        if not cjk:
            continue
        start = ev["offset"] / 1e7
        end = (ev["offset"] + ev["duration"]) / 1e7
        n = len(cjk)
        step = (end - start) / n if n > 0 else 0.0
        for idx, ch in enumerate(cjk):
            char_slices.append({
                "char": ch,
                "start": round(start + idx * step, 3),
                "end": round(start + (idx + 1) * step, 3),
            })

    # 2. 跳过开头对应的标题/朝代/作者汉字
    cursor = 0
    for h_ch in header_cjk:
        # 在小窗口内向前匹配，防止标点或数字微差导致错位
        found = False
        for look in range(cursor, min(cursor + 4, len(char_slices))):
            if char_slices[look]["char"] == h_ch:
                cursor = look + 1
                found = True
                break
        if not found and cursor < len(char_slices):
            cursor += 1

    # 3. 逐字对齐正文汉字
    body_slices = char_slices[cursor:]
    timestamps: list[dict] = []
    b_idx = 0
    last_end = body_slices[0]["start"] if body_slices else 0.0

    for target in body_targets:
        matched = None
        for look in range(b_idx, min(b_idx + 3, len(body_slices))):
            if body_slices[look]["char"] == target["char"]:
                matched = body_slices[look]
                b_idx = look + 1
                break
        if matched is None:
            if b_idx < len(body_slices):
                matched = body_slices[b_idx]
                b_idx += 1
            else:
                # 极端兜底：保证数组长度与正文汉字严格一致
                matched = {"start": round(last_end, 3), "end": round(last_end + 0.35, 3)}

        start_s = max(last_end, matched["start"])
        end_s = max(start_s + 0.08, matched["end"])
        last_end = end_s
        timestamps.append({
            "lineIndex": target["lineIndex"],
            "charIndex": target["charIndex"],
            "char": target["char"],
            "start": round(start_s, 3),
            "end": round(end_s, 3),
        })

    return timestamps


async def synthesize_with_boundaries(text: str, out_mp3: Path) -> list[dict]:
    """调用 edge-tts 生成 MP3 并收集 WordBoundary 事件。"""
    out_mp3.parent.mkdir(parents=True, exist_ok=True)
    communicate = edge_tts.Communicate(text=text, voice=VOICE, rate=RATE)
    boundaries: list[dict] = []

    with out_mp3.open("wb") as f:
        async for chunk in communicate.stream():
            ctype = chunk.get("type")
            if ctype == "audio":
                f.write(chunk["data"])
            elif ctype == "WordBoundary":
                boundaries.append({
                    "offset": chunk.get("offset", 0),
                    "duration": chunk.get("duration", 0),
                    "text": chunk.get("text", ""),
                })
    return boundaries


def sync_fallback_js(data: dict) -> None:
    js_content = (
        "/* 由 scripts/generate_audio.py 自动同步，用于在 file:// 协议下免服务器打开 index.html */\n"
        "window.__POEMS_FALLBACK__ = "
        + json.dumps(data, ensure_ascii=False, indent=2)
        + ";\n"
    )
    FALLBACK_JS.write_text(js_content, encoding="utf-8")


async def run_generation(skip_chars: bool, force: bool) -> None:
    data = json.loads(POEMS_JSON.read_text(encoding="utf-8"))
    poems = data.get("poems", [])

    print(f"使用音色: {VOICE} | 语速: {RATE} | 共 {len(poems)} 首古诗")
    generated_poems = 0
    skipped_poems = 0

    for idx, poem in enumerate(poems, start=1):
        poem_id = poem["id"]
        rel_audio = f"assets/audio/poems/{poem_id}.mp3"
        out_mp3 = ROOT_DIR / rel_audio
        poem_hash = compute_poem_hash(poem)
        spoken_text, header_cjk, body_targets = build_spoken_text_and_targets(poem)

        is_cached = (
            not force
            and out_mp3.exists()
            and poem.get("audioHash") == poem_hash
            and poem.get("audioFile") == rel_audio
            and len(poem.get("timestamps", [])) == len(body_targets)
        )
        if is_cached:
            print(f"[{idx}/{len(poems)}] 跳过已缓存: 《{poem['title']}》")
            skipped_poems += 1
            continue

        print(f"[{idx}/{len(poems)}] 正在合成整首音频: 《{poem['title']}》...")
        boundaries = await synthesize_with_boundaries(spoken_text, out_mp3)
        timestamps = align_boundaries_to_targets(boundaries, header_cjk, body_targets)

        poem["audioFile"] = rel_audio
        poem["audioHash"] = poem_hash
        poem["timestamps"] = timestamps
        generated_poems += 1

        # 增量保存，支持中断后断点续传
        POEMS_JSON.write_text(
            json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )

    print(f"整首音频处理完成：新生成 {generated_poems} 首，跳过 {skipped_poems} 首。")

    if not skip_chars:
        unique_chars: dict[tuple[str, str], Path] = {}
        for poem in poems:
            for line in poem.get("lines", []):
                for tk in line:
                    if tk.get("isPunctuation") or not tk.get("char"):
                        continue
                    ch = tk["char"]
                    py = tk.get("pinyin", "")
                    ascii_py = pinyin_to_ascii_tone(py)
                    filename = f"{ch}_{ascii_py}.mp3"
                    unique_chars[(ch, py)] = CHARS_AUDIO_DIR / filename

        todo = [(k, p) for k, p in unique_chars.items() if force or not p.exists()]
        print(f"去重单字音频：总计 {len(unique_chars)} 个，待生成 {len(todo)} 个。")
        for i, ((ch, py), out_path) in enumerate(todo, start=1):
            print(f"  [{i}/{len(todo)}] 合成单字: {ch} ({py}) -> {out_path.name}")
            # 传入单字句号，保证单字发音饱满不吞音
            await synthesize_with_boundaries(f"{ch}。", out_path)

    sync_fallback_js(data)
    print(f"已写回 {POEMS_JSON.name} 并同步更新 {FALLBACK_JS.name}。")


def main() -> int:
    parser = argparse.ArgumentParser(description="使用 edge-tts 批量生成古诗离线音频与逐字时间戳")
    parser.add_argument("--skip-chars", action="store_true", help="跳过单字点读音频生成")
    parser.add_argument("--force", action="store_true", help="忽略缓存，强制重新生成所有音频")
    args = parser.parse_args()

    asyncio.run(run_generation(skip_chars=args.skip_chars, force=args.force))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
