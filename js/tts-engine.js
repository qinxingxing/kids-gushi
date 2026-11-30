/**
 * 离线音频播放与逐字时间轴同步引擎
 * 优先级：
 *   1. 离线预生成 AI 拟真音频（poem.audioFile + poem.timestamps，rAF 高频同步）
 *   2. 家长自定义录制音频（poem.customAudioDataUrl）
 *   3. 安卓原生 TextToSpeech（window.AndroidTTS）
 *   4. 浏览器 Web Speech API（window.speechSynthesis）
 *   5. 纯视觉时间轴兜底（确保任何环境不报错、不卡死）
 *
 * 单字点读优先播放 assets/audio/chars/{字}_{拼音}.mp3，未命中则自动降级为本地 TTS。
 */
(function (global) {
  "use strict";

  var localAudioRegistry = {};
  var activeState = {
    playing: false,
    paused: false,
    mode: "continuous", // "continuous" | "follow"
    speed: "slow", // "slow" | "normal"
    poem: null,
    lineIdx: 0,
    runToken: 0,
    timers: [],
    rafId: null,
    currentAudio: null,
    isTimestampAudio: false,
    lineRanges: [] // [{ start: number, end: number }]
  };

  var callbacks = {
    onHighlight: function () {},
    onLineStart: function () {},
    onLinePause: function () {},
    onComplete: function () {},
    onStateChange: function () {}
  };

  var TONE_REVERSE = {
    "ā": ["a", 1], "á": ["a", 2], "ǎ": ["a", 3], "à": ["a", 4],
    "ō": ["o", 1], "ó": ["o", 2], "ǒ": ["o", 3], "ò": ["o", 4],
    "ē": ["e", 1], "é": ["e", 2], "ě": ["e", 3], "è": ["e", 4],
    "ī": ["i", 1], "í": ["i", 2], "ǐ": ["i", 3], "ì": ["i", 4],
    "ū": ["u", 1], "ú": ["u", 2], "ǔ": ["u", 3], "ù": ["u", 4],
    "ǖ": ["v", 1], "ǘ": ["v", 2], "ǚ": ["v", 3], "ǜ": ["v", 4],
    "ü": ["v", 0]
  };

  function pinyinToAsciiTone(py) {
    var tone = 5;
    var out = "";
    var s = String(py || "").trim().toLowerCase();
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (TONE_REVERSE[ch]) {
        out += TONE_REVERSE[ch][0];
        if (TONE_REVERSE[ch][1]) tone = TONE_REVERSE[ch][1];
      } else {
        out += ch;
      }
    }
    return out ? out + tone : "unknown";
  }

  function setCallbacks(cbs) {
    if (!cbs) return;
    Object.keys(cbs).forEach(function (k) {
      if (typeof cbs[k] === "function") callbacks[k] = cbs[k];
    });
  }

  /**
   * 预留本地 MP3 音频替换接口
   */
  function registerLocalAudio(poemId, config) {
    if (poemId && config) {
      localAudioRegistry[poemId] = config;
    }
  }

  function clearTimers() {
    for (var i = 0; i < activeState.timers.length; i++) {
      clearTimeout(activeState.timers[i]);
    }
    activeState.timers = [];
    if (activeState.rafId !== null) {
      cancelAnimationFrame(activeState.rafId);
      activeState.rafId = null;
    }
  }

  function stop() {
    activeState.runToken += 1;
    activeState.playing = false;
    activeState.paused = false;
    activeState.isTimestampAudio = false;
    clearTimers();

    if (activeState.currentAudio) {
      try {
        activeState.currentAudio.onended = null;
        activeState.currentAudio.onerror = null;
        activeState.currentAudio.pause();
        activeState.currentAudio.currentTime = 0;
      } catch (e) {}
      activeState.currentAudio = null;
    }
    if (global.AndroidTTS && typeof global.AndroidTTS.stop === "function") {
      try {
        global.AndroidTTS.stop();
      } catch (e) {}
    }
    if (global.speechSynthesis) {
      try {
        global.speechSynthesis.cancel();
      } catch (e) {}
    }
    callbacks.onHighlight(-99, -1);
    callbacks.onStateChange({ playing: false, paused: false });
  }

  function hasAndroidTTS() {
    if (!global.AndroidTTS || typeof global.AndroidTTS.speak !== "function") {
      return false;
    }
    if (typeof global.AndroidTTS.isReady === "function") {
      try {
        return !!global.AndroidTTS.isReady();
      } catch (e) {
        return false;
      }
    }
    return true;
  }

  function getAudioPlaybackRate() {
    return activeState.speed === "slow" ? 0.8 : 1.0;
  }

  function getTtsRate() {
    if (hasAndroidTTS()) {
      return activeState.speed === "slow" ? 0.38 : 0.85;
    }
    return activeState.speed === "slow" ? 0.58 : 0.90;
  }

  function computeLineRanges(poem) {
    var ranges = [];
    var ts = poem.timestamps || [];
    for (var l = 0; l < poem.lines.length; l++) {
      var minStart = Infinity;
      var maxEnd = 0;
      for (var i = 0; i < ts.length; i++) {
        if (ts[i].lineIndex === l) {
          if (ts[i].start < minStart) minStart = ts[i].start;
          if (ts[i].end > maxEnd) maxEnd = ts[i].end;
        }
      }
      if (minStart === Infinity) minStart = 0;
      ranges.push({ start: minStart, end: maxEnd });
    }
    return ranges;
  }

  /**
   * 使用预生成整首 MP3 + timestamps + requestAnimationFrame 精准高亮
   */
  function startTimestampAudio(poem, startLineIdx, token) {
    var audio = new Audio(poem.audioFile);
    audio.playbackRate = getAudioPlaybackRate();
    activeState.currentAudio = audio;
    activeState.isTimestampAudio = true;
    activeState.lineRanges = computeLineRanges(poem);
    activeState.lineIdx = startLineIdx;

    var ts = poem.timestamps;
    var lastHighlightKey = "";
    var fallbackTriggered = false;

    function fallbackToTts() {
      if (fallbackTriggered || token !== activeState.runToken) return;
      fallbackTriggered = true;
      activeState.isTimestampAudio = false;
      activeState.currentAudio = null;
      clearTimers();
      playLineWithTtsOrLocal(poem, Math.max(0, activeState.lineIdx), token);
    }

    function startRafLoop() {
      if (activeState.rafId !== null) {
        cancelAnimationFrame(activeState.rafId);
      }
      function tick() {
        if (token !== activeState.runToken || activeState.paused || !activeState.currentAudio) {
          return;
        }
        var t = audio.currentTime;

        // 一句一跟读模式：到达当前正文句最后一个字的 end 时间点自动精准暂停
        if (activeState.mode === "follow" && activeState.lineIdx >= 0) {
          var range = activeState.lineRanges[activeState.lineIdx];
          if (range && range.end > 0 && t >= range.end + 0.06) {
            audio.pause();
            activeState.paused = true;
            callbacks.onHighlight(-99, -1);
            callbacks.onStateChange({ playing: true, paused: true, lineIdx: activeState.lineIdx });
            callbacks.onLinePause(activeState.lineIdx, activeState.lineIdx >= poem.lines.length - 1);
            return;
          }
        }

        // 查找当前时间命中的单字
        var matched = null;
        for (var i = 0; i < ts.length; i++) {
          var item = ts[i];
          if (t >= item.start && t <= item.end + 0.05) {
            matched = item;
            break;
          }
        }
        if (matched) {
          var key = matched.lineIndex + ":" + matched.charIndex;
          if (key !== lastHighlightKey) {
            lastHighlightKey = key;
            activeState.lineIdx = matched.lineIndex;
            callbacks.onHighlight(matched.lineIndex, matched.charIndex);
          }
        }

        activeState.rafId = requestAnimationFrame(tick);
      }
      activeState.rafId = requestAnimationFrame(tick);
    }

    audio._startRafLoop = startRafLoop;

    audio.onerror = fallbackToTts;
    audio.onended = function () {
      if (token !== activeState.runToken || fallbackTriggered) return;
      clearTimers();
      activeState.playing = false;
      activeState.paused = false;
      activeState.isTimestampAudio = false;
      activeState.currentAudio = null;
      callbacks.onHighlight(-99, -1);
      callbacks.onStateChange({ playing: false, paused: false });
      callbacks.onComplete(poem);
    };

    var startAt = 0;
    if (startLineIdx > 0 && activeState.lineRanges[startLineIdx]) {
      startAt = Math.max(0, activeState.lineRanges[startLineIdx].start - 0.05);
    }

    var beginPlay = function () {
      if (token !== activeState.runToken || fallbackTriggered) return;
      if (startAt > 0) {
        try {
          audio.currentTime = startAt;
        } catch (e) {}
      }
      audio.playbackRate = getAudioPlaybackRate();
      audio.play().then(function () {
        if (token !== activeState.runToken) return;
        callbacks.onStateChange({ playing: true, paused: false, lineIdx: activeState.lineIdx });
        startRafLoop();
      }).catch(fallbackToTts);
    };

    if (audio.readyState >= 1) {
      beginPlay();
    } else {
      audio.onloadedmetadata = beginPlay;
      audio.load();
    }
  }

  /**
   * 播放家长自定义录制的音频（无 timestamps 时按总时长均匀驱动高亮）
   */
  function startCustomRecordedAudio(poem, token) {
    var audio = new Audio(poem.customAudioDataUrl);
    audio.playbackRate = getAudioPlaybackRate();
    activeState.currentAudio = audio;
    activeState.isTimestampAudio = false;

    var charTargets = [];
    for (var l = 0; l < poem.lines.length; l++) {
      for (var c = 0; c < poem.lines[l].length; c++) {
        if (!poem.lines[l][c].isPunctuation) {
          charTargets.push({ lineIndex: l, charIndex: c });
        }
      }
    }

    function fallbackToTts() {
      if (token !== activeState.runToken) return;
      activeState.currentAudio = null;
      clearTimers();
      playLineWithTtsOrLocal(poem, 0, token);
    }

    audio.onerror = fallbackToTts;
    audio.onended = function () {
      if (token !== activeState.runToken) return;
      clearTimers();
      activeState.playing = false;
      activeState.paused = false;
      activeState.currentAudio = null;
      callbacks.onHighlight(-99, -1);
      callbacks.onStateChange({ playing: false, paused: false });
      callbacks.onComplete(poem);
    };

    function tick() {
      if (token !== activeState.runToken || activeState.paused || !activeState.currentAudio) return;
      if (audio.duration && isFinite(audio.duration) && charTargets.length > 0) {
        var ratio = Math.min(0.999, Math.max(0, audio.currentTime / audio.duration));
        var idx = Math.floor(ratio * charTargets.length);
        var target = charTargets[idx];
        callbacks.onHighlight(target.lineIndex, target.charIndex);
      }
      activeState.rafId = requestAnimationFrame(tick);
    }

    audio.play().then(function () {
      if (token !== activeState.runToken) return;
      callbacks.onStateChange({ playing: true, paused: false, lineIdx: 0 });
      activeState.rafId = requestAnimationFrame(tick);
    }).catch(fallbackToTts);
  }

  function pickChineseVoice() {
    if (!global.speechSynthesis) return null;
    var voices = global.speechSynthesis.getVoices() || [];
    var zhVoices = voices.filter(function (v) {
      return v.lang && v.lang.toLowerCase().indexOf("zh") === 0;
    });
    if (zhVoices.length === 0) return null;

    var preferredNames = ["xiaoxiao", "tingting", "ting-ting", "huihui", "yaoyao", "meijia", "mei-jia", "sin-ji", "普通话", "chinese"];
    for (var i = 0; i < preferredNames.length; i++) {
      var kw = preferredNames[i];
      for (var j = 0; j < zhVoices.length; j++) {
        if (zhVoices[j].name && zhVoices[j].name.toLowerCase().indexOf(kw) !== -1) {
          return zhVoices[j];
        }
      }
    }
    return zhVoices[0];
  }

  function buildLineTimeline(tokens, rate) {
    var baseCharMs = Math.round(330 / rate);
    var commaPauseMs = Math.round(200 / rate);
    var periodPauseMs = Math.round(320 / rate);

    var events = [];
    var text = "";
    var charToTokenMap = {};
    var elapsed = 0;

    for (var i = 0; i < tokens.length; i++) {
      var tk = tokens[i];
      if (tk.isPunctuation) {
        text += tk.char;
        elapsed += (tk.char === "，" || tk.char === "、") ? commaPauseMs : periodPauseMs;
      } else {
        charToTokenMap[text.length] = i;
        text += tk.char;
        events.push({
          tokenIdx: i,
          startMs: elapsed,
          durationMs: baseCharMs
        });
        elapsed += baseCharMs;
      }
    }

    return {
      text: text,
      events: events,
      charToTokenMap: charToTokenMap,
      totalMs: elapsed
    };
  }

  function speakLineWithAndroidTTS(poem, lineIdx, token) {
    var tokens = poem.lines[lineIdx];
    var timeline = buildLineTimeline(tokens, getTtsRate());
    callbacks.onLineStart(lineIdx);

    var uttId = "line_" + token + "_" + lineIdx;
    var started = false;
    var ended = false;

    function startTimeline() {
      if (started || ended || token !== activeState.runToken) return;
      started = true;
      timeline.events.forEach(function (ev) {
        var t = setTimeout(function () {
          if (token !== activeState.runToken || ended) return;
          callbacks.onHighlight(lineIdx, ev.tokenIdx);
        }, ev.startMs);
        activeState.timers.push(t);
      });
    }

    global.__onAndroidTTSStart = function (id) {
      if (id === uttId && token === activeState.runToken) startTimeline();
    };
    global.__onAndroidTTSDone = function (id) {
      if (id === uttId && token === activeState.runToken && !ended) {
        ended = true;
        clearTimers();
        handleLineFinished(poem, lineIdx, token);
      }
    };
    global.__onAndroidTTSError = function (id) {
      if (id === uttId && token === activeState.runToken && !ended) {
        ended = true;
        clearTimers();
        runFallbackTimeline(lineIdx, timeline, token, function () {
          handleLineFinished(poem, lineIdx, token);
        });
      }
    };

    var safety = setTimeout(function () {
      if (!started && !ended && token === activeState.runToken) startTimeline();
    }, 100);
    activeState.timers.push(safety);

    var endGuard = setTimeout(function () {
      if (!ended && token === activeState.runToken) {
        ended = true;
        clearTimers();
        handleLineFinished(poem, lineIdx, token);
      }
    }, Math.max(timeline.totalMs + 2800, 3500));
    activeState.timers.push(endGuard);

    global.AndroidTTS.speak(timeline.text, getTtsRate(), uttId);
  }

  function speakLineWithWebSpeech(poem, lineIdx, token) {
    if (hasAndroidTTS()) {
      speakLineWithAndroidTTS(poem, lineIdx, token);
      return;
    }
    var tokens = poem.lines[lineIdx];
    var timeline = buildLineTimeline(tokens, getTtsRate());
    callbacks.onLineStart(lineIdx);

    if (!global.speechSynthesis || typeof global.SpeechSynthesisUtterance === "undefined") {
      runFallbackTimeline(lineIdx, timeline, token, function () {
        handleLineFinished(poem, lineIdx, token);
      });
      return;
    }

    try {
      global.speechSynthesis.cancel();
    } catch (e) {}

    var utter = new global.SpeechSynthesisUtterance(timeline.text);
    utter.lang = "zh-CN";
    utter.rate = getTtsRate();
    utter.pitch = 1.05;
    var voice = pickChineseVoice();
    if (voice) utter.voice = voice;

    var boundarySupported = false;
    var timelineStarted = false;
    var ended = false;

    function startScheduledTimeline() {
      if (timelineStarted || boundarySupported || token !== activeState.runToken) return;
      timelineStarted = true;
      timeline.events.forEach(function (ev) {
        var t = setTimeout(function () {
          if (token !== activeState.runToken || boundarySupported || ended) return;
          callbacks.onHighlight(lineIdx, ev.tokenIdx);
        }, ev.startMs);
        activeState.timers.push(t);
      });
    }

    utter.onstart = function () {
      if (token !== activeState.runToken) return;
      startScheduledTimeline();
    };

    utter.onboundary = function (e) {
      if (token !== activeState.runToken || ended) return;
      if (typeof e.charIndex === "number") {
        var tkIdx = timeline.charToTokenMap[e.charIndex];
        if (typeof tkIdx === "number") {
          boundarySupported = true;
          clearTimers();
          callbacks.onHighlight(lineIdx, tkIdx);
        }
      }
    };

    utter.onend = function () {
      if (token !== activeState.runToken || ended) return;
      ended = true;
      clearTimers();
      handleLineFinished(poem, lineIdx, token);
    };

    utter.onerror = function () {
      if (token !== activeState.runToken || ended) return;
      ended = true;
      clearTimers();
      runFallbackTimeline(lineIdx, timeline, token, function () {
        handleLineFinished(poem, lineIdx, token);
      });
    };

    var safetyTimer = setTimeout(function () {
      if (!timelineStarted && !boundarySupported && !ended && token === activeState.runToken) {
        startScheduledTimeline();
      }
    }, 80);
    activeState.timers.push(safetyTimer);

    var endGuard = setTimeout(function () {
      if (!ended && token === activeState.runToken) {
        ended = true;
        clearTimers();
        handleLineFinished(poem, lineIdx, token);
      }
    }, Math.max(timeline.totalMs + 2800, 3500));
    activeState.timers.push(endGuard);

    global.speechSynthesis.speak(utter);
  }

  function runFallbackTimeline(lineIdx, timeline, token, onDone) {
    timeline.events.forEach(function (ev) {
      var t = setTimeout(function () {
        if (token !== activeState.runToken) return;
        callbacks.onHighlight(lineIdx, ev.tokenIdx);
      }, ev.startMs);
      activeState.timers.push(t);
    });
    var doneTimer = setTimeout(function () {
      if (token !== activeState.runToken) return;
      onDone();
    }, timeline.totalMs + 150);
    activeState.timers.push(doneTimer);
  }

  function speakLineWithRegisteredAudio(poem, lineIdx, audioCfg, token) {
    var url = audioCfg.lineUrls[lineIdx];
    var tokens = poem.lines[lineIdx];
    callbacks.onLineStart(lineIdx);

    var audio = new Audio(url);
    activeState.currentAudio = audio;
    audio.playbackRate = getAudioPlaybackRate();

    var customTimings = audioCfg.timings && audioCfg.timings[lineIdx];

    audio.ontimeupdate = function () {
      if (token !== activeState.runToken) return;
      var ms = audio.currentTime * 1000;
      if (customTimings && customTimings.length) {
        for (var i = customTimings.length - 1; i >= 0; i--) {
          if (ms >= customTimings[i]) {
            callbacks.onHighlight(lineIdx, i);
            break;
          }
        }
      } else if (audio.duration && isFinite(audio.duration)) {
        var charTokens = [];
        for (var j = 0; j < tokens.length; j++) {
          if (!tokens[j].isPunctuation) charTokens.push(j);
        }
        var ratio = Math.min(0.999, audio.currentTime / audio.duration);
        var idx = Math.floor(ratio * charTokens.length);
        callbacks.onHighlight(lineIdx, charTokens[idx]);
      }
    };

    audio.onended = function () {
      if (token !== activeState.runToken) return;
      activeState.currentAudio = null;
      handleLineFinished(poem, lineIdx, token);
    };

    audio.onerror = function () {
      if (token !== activeState.runToken) return;
      activeState.currentAudio = null;
      speakLineWithWebSpeech(poem, lineIdx, token);
    };

    audio.play().catch(function () {
      if (token !== activeState.runToken) return;
      speakLineWithWebSpeech(poem, lineIdx, token);
    });
  }

  function handleLineFinished(poem, lineIdx, token) {
    if (token !== activeState.runToken) return;
    callbacks.onHighlight(-99, -1);

    if (activeState.mode === "follow") {
      activeState.paused = true;
      callbacks.onStateChange({ playing: true, paused: true, lineIdx: lineIdx });
      callbacks.onLinePause(lineIdx, lineIdx >= poem.lines.length - 1);
      return;
    }

    if (lineIdx + 1 < poem.lines.length) {
      var pauseBetweenLines = activeState.speed === "slow" ? 550 : 380;
      var t = setTimeout(function () {
        if (token !== activeState.runToken) return;
        playLineWithTtsOrLocal(poem, lineIdx + 1, token);
      }, pauseBetweenLines);
      activeState.timers.push(t);
    } else {
      activeState.playing = false;
      activeState.paused = false;
      callbacks.onStateChange({ playing: false, paused: false });
      callbacks.onComplete(poem);
    }
  }

  function playLineWithTtsOrLocal(poem, lineIdx, token) {
    activeState.lineIdx = lineIdx;
    activeState.paused = false;
    callbacks.onStateChange({ playing: true, paused: false, lineIdx: lineIdx });

    var audioCfg = localAudioRegistry[poem.id];
    if (audioCfg && audioCfg.lineUrls && audioCfg.lineUrls[lineIdx]) {
      speakLineWithRegisteredAudio(poem, lineIdx, audioCfg, token);
    } else {
      speakLineWithWebSpeech(poem, lineIdx, token);
    }
  }

  function startPoem(poem, options) {
    stop();
    if (!poem || !poem.lines || poem.lines.length === 0) return;

    activeState.poem = poem;
    activeState.mode = (options && options.mode) || activeState.mode;
    activeState.speed = (options && options.speed) || activeState.speed;
    activeState.lineIdx = (options && typeof options.startLine === "number") ? options.startLine : 0;
    activeState.playing = true;
    activeState.paused = false;

    var token = activeState.runToken;

    // 1. 优先使用预生成的整首离线 AI MP3 + 逐字时间戳
    if (poem.audioFile && Array.isArray(poem.timestamps) && poem.timestamps.length > 0) {
      startTimestampAudio(poem, activeState.lineIdx, token);
      return;
    }

    // 2. 家长录制的本地声音
    if (poem.customAudioDataUrl) {
      startCustomRecordedAudio(poem, token);
      return;
    }

    // 3. 降级为系统本地 TTS（AndroidTTS / Web Speech API）
    playLineWithTtsOrLocal(poem, activeState.lineIdx, token);
  }

  function replayCurrentLine() {
    if (!activeState.poem) return;
    if (activeState.isTimestampAudio && activeState.currentAudio) {
      var range = activeState.lineRanges[activeState.lineIdx];
      var startAt = range ? Math.max(0, range.start - 0.05) : 0;
      activeState.paused = false;
      activeState.currentAudio.currentTime = startAt;
      activeState.currentAudio.playbackRate = getAudioPlaybackRate();
      activeState.currentAudio.play().then(function () {
        callbacks.onStateChange({ playing: true, paused: false, lineIdx: activeState.lineIdx });
        if (activeState.currentAudio._startRafLoop) {
          activeState.currentAudio._startRafLoop();
        }
      }).catch(function () {});
      return;
    }

    var poem = activeState.poem;
    var idx = activeState.lineIdx;
    stop();
    activeState.poem = poem;
    activeState.playing = true;
    playLineWithTtsOrLocal(poem, idx, activeState.runToken);
  }

  function nextLine() {
    if (!activeState.poem) return;
    var poem = activeState.poem;
    var nextIdx = activeState.lineIdx + 1;
    if (nextIdx >= poem.lines.length) {
      stop();
      callbacks.onComplete(poem);
      return;
    }

    if (activeState.isTimestampAudio && activeState.currentAudio) {
      activeState.lineIdx = nextIdx;
      var range = activeState.lineRanges[nextIdx];
      var startAt = range ? Math.max(0, range.start - 0.05) : activeState.currentAudio.currentTime;
      activeState.paused = false;
      activeState.currentAudio.currentTime = startAt;
      activeState.currentAudio.playbackRate = getAudioPlaybackRate();
      activeState.currentAudio.play().then(function () {
        callbacks.onStateChange({ playing: true, paused: false, lineIdx: nextIdx });
        if (activeState.currentAudio._startRafLoop) {
          activeState.currentAudio._startRafLoop();
        }
      }).catch(function () {});
      return;
    }

    stop();
    activeState.poem = poem;
    activeState.playing = true;
    playLineWithTtsOrLocal(poem, nextIdx, activeState.runToken);
  }

  function setSpeed(speed) {
    activeState.speed = speed === "normal" ? "normal" : "slow";
    if (activeState.currentAudio) {
      try {
        activeState.currentAudio.playbackRate = getAudioPlaybackRate();
      } catch (e) {}
    }
  }

  function setMode(mode) {
    activeState.mode = mode === "follow" ? "follow" : "continuous";
  }

  /**
   * 单字点读：优先播放 assets/audio/chars/{字}_{拼音}.mp3，未命中则降级调用本地 TTS
   */
  function speakChar(ch, pinyin) {
    if (!ch) return;
    if (!pinyin) {
      speakText(ch);
      return;
    }
    var asciiPy = pinyinToAsciiTone(pinyin);
    var url = "assets/audio/chars/" + encodeURIComponent(ch + "_" + asciiPy) + ".mp3";
    var audio = new Audio(url);
    var fellBack = false;
    function fallback() {
      if (fellBack) return;
      fellBack = true;
      speakText(ch);
    }
    audio.onerror = fallback;
    audio.play().catch(fallback);
  }

  /**
   * 文本朗读（词组、语音鼓励、单字降级）
   */
  function speakText(text, rateOverride) {
    if (!text) return;
    var rate = typeof rateOverride === "number" ? rateOverride : getTtsRate();
    if (hasAndroidTTS()) {
      try {
        global.AndroidTTS.speak(text, rate, "single_" + Date.now());
        return;
      } catch (e) {}
    }
    if (!global.speechSynthesis || typeof global.SpeechSynthesisUtterance === "undefined") {
      return;
    }
    try {
      global.speechSynthesis.cancel();
    } catch (e) {}
    var utter = new global.SpeechSynthesisUtterance(text);
    utter.lang = "zh-CN";
    utter.rate = rate;
    utter.pitch = 1.08;
    var voice = pickChineseVoice();
    if (voice) utter.voice = voice;
    global.speechSynthesis.speak(utter);
  }

  /**
   * 播放完成鼓励语音：优先使用预生成的 assets/audio/common/praise.mp3，未命中自动降级本地 TTS
   */
  function playPraise() {
    var audio = new Audio("assets/audio/common/praise.mp3");
    var fellBack = false;
    function fallback() {
      if (fellBack) return;
      fellBack = true;
      speakText("太棒了！你读完了一首古诗，获得一颗小星星！", 0.95);
    }
    audio.onerror = fallback;
    audio.play().catch(fallback);
  }

  if (global.speechSynthesis && typeof global.speechSynthesis.onvoiceschanged !== "undefined") {
    global.speechSynthesis.onvoiceschanged = function () {
      pickChineseVoice();
    };
  }

  global.TTSEngine = {
    setCallbacks: setCallbacks,
    registerLocalAudio: registerLocalAudio,
    startPoem: startPoem,
    stop: stop,
    replayCurrentLine: replayCurrentLine,
    nextLine: nextLine,
    setSpeed: setSpeed,
    setMode: setMode,
    speakChar: speakChar,
    speakText: speakText,
    playPraise: playPraise,
    getState: function () {
      return {
        playing: activeState.playing,
        paused: activeState.paused,
        mode: activeState.mode,
        speed: activeState.speed,
        lineIdx: activeState.lineIdx
      };
    }
  };
})(window);
