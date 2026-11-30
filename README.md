# 小童诗屋 · 3–6岁古诗背诵与认字应用（完全离线版）

专为 3–6 岁幼儿园小朋友设计的古诗朗读与认字离线 Web 应用：护眼米纸色 `#FAF6EE`、标准楷体超大字、严格居中的带声调拼音、逐字同步高亮朗读、一句一跟读、点字发音、田字格认字卡、家长手动录入与多音字校对。

## 目录结构

- `index.html`：应用主页面（零外部 CDN、零联网请求）
- `styles.css`：适龄护眼主题样式与田字格/米字格样式
- `poems.json`：独立解耦的古诗词数据库（已预置前 15 首含启蒙精选及部编版一年级全部古诗）
- `poems-fallback.js`：`poems.json` 的离线同步副本（用于直接双击 `index.html` 时绕过浏览器的 `file://` CORS 限制）
- `js/pinyin-dict.js`：离线本地汉语拼音库（支持多音字候选与数字声调转换）
- `js/word-dict.js`：离线儿童常用字组词库（生僻字自动降级，不报错）
- `js/svg-art.js`：本地内置简笔 SVG 插画库
- `js/tts-engine.js`：Web Speech API 朗读与逐字时间轴同步引擎（预留 `TTSEngine.registerLocalAudio` 本地 MP3 替换接口）
- `js/app.js`：主应用逻辑（分阶导航、星星激励、家长防误触验证与手动录入）
- `scripts/import_poems.py`：部编版大纲 112 首古诗批量转换与导入脚本
- `scripts/sample_grade2.txt`：批量导入格式示例（《村居》《咏柳》）

## 本地运行方法

### 方式一：本地静态服务器运行（推荐，直接读取 `poems.json`）

```bash
cd gushi-kids
python -m http.server 8080
```

然后在手机、iPad 或电脑浏览器打开 `http://localhost:8080`（局域网内同一 Wi-Fi 下手机/iPad 可通过电脑局域网 IP 访问并添加到桌面）。

### 方式二：直接双击打开（免服务器）

直接双击 `index.html` 即可在浏览器中离线打开使用（当 `fetch('./poems.json')` 受 `file://` 限制时，自动读取 `poems-fallback.js`）。

## 批量导入剩余部编版古诗（二至六年级，共 112 首）

1. 按 `scripts/sample_grade2.txt` 的格式准备好古诗文本文件（多首诗用 `---` 分隔，多音字可用 `长[zhǎng]` 显式指定）。
2. 运行导入脚本：

```bash
python scripts/import_poems.py scripts/sample_grade2.txt
```

脚本会自动查本地拼音库（若本机已安装 `pypinyin` 也会自动兜底生僻字），将新古诗合并写入 `poems.json`，并同步更新 `poems-fallback.js`。

## 替换/接入本地 MP3 录音

在 `js/app.js` 初始化后或单独的配置文件中调用：

```js
TTSEngine.registerLocalAudio("yong-e", {
  lineUrls: [
    "audio/yong-e-0.mp3",
    "audio/yong-e-1.mp3",
    "audio/yong-e-2.mp3",
    "audio/yong-e-3.mp3"
  ]
});
```

引擎会自动使用本地 MP3 播放，并在音频不可用时无缝回退到浏览器本地 TTS。
