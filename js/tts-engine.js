/**
 * 离线语音朗读与逐字同步高亮引擎
 * - 优先使用浏览器本地 Web Speech API（zh-CN 女声/自然音色）
 * - 内置本地 MP3 音频替换接口（registerLocalAudio），可无缝切换为真人录音
 * - 双轨逐字时间轴同步：优先响应 onboundary 事件，若系统 TTS 不支持则自动启用加权时间轴调度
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
    currentAudio: null
  };

  var callbacks = {
    onHighlight: function () {},
    onLineStart: function () {},
    onLinePause: function () {},
    onComplete: function () {},
    onStateChange: function () {}
  };

  function setCallbacks(cbs) {
    if (!cbs) return;
    Object.keys(cbs).forEach(function (k) {
      if (typeof cbs[k] === "function") callbacks[k] = cbs[k];
    });
  }

  /**
   * 预留本地 MP3 音频替换接口
   * @param {string} poemId
   * @param {object} config { lineUrls?: string[], fullUrl?: string, timings?: number[][] }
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
  }

  function stop() {
    activeState.runToken += 1;
    activeState.playing = false;
    activeState.paused = false;
    clearTimers();
    if (activeState.currentAudio) {
      try {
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
    callbacks.onHighlight(-1, -1);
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

  function getRate() {
    if (hasAndroidTTS()) {
      // 安卓/鸿蒙系统 TTS 语速普遍偏快，慢速调至 0.38 才适合 3-6 岁幼儿跟读
      return activeState.speed === "slow" ? 0.38 : 0.85;
    }
    return activeState.speed === "slow" ? 0.58 : 0.90;
  }

  function pickChineseVoice() {
    if (!global.speechSynthesis) return null;
    var voices = global.speechSynthesis.getVoices() || [];
    var zhVoices = voices.filter(function (v) {
      return v.lang && v.lang.toLowerCase().indexOf("zh") === 0;
    });
    if (zhVoices.length === 0) return null;

    // 优先选择常见的中文女声/自然音色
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

  /**
   * 计算一行诗句的逐字时间轴（毫秒）
   */
  function buildLineTimeline(tokens, rate) {
    var baseCharMs = Math.round(330 / rate);
    var commaPauseMs = Math.round(200 / rate);
    var periodPauseMs = Math.round(320 / rate);

    var events = [];
    var text = "";
    var charToTokenMap = {}; // textIndex -> tokenIndex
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
    var timeline = buildLineTimeline(tokens, getRate());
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

    global.AndroidTTS.speak(timeline.text, getRate(), uttId);
  }

  function speakLineWithWebSpeech(poem, lineIdx, token) {
    if (hasAndroidTTS()) {
      speakLineWithAndroidTTS(poem, lineIdx, token);
      return;
    }
    var tokens = poem.lines[lineIdx];
    var timeline = buildLineTimeline(tokens, getRate());
    callbacks.onLineStart(lineIdx);

    if (!global.speechSynthesis || typeof global.SpeechSynthesisUtterance === "undefined") {
      // 无 Web Speech API 时的纯时间轴降级演示（保证界面不报错且高亮仍可走完）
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
    utter.rate = getRate();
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
      // 若语音引擎报错，降级走完本句时间轴，不卡死流程
      runFallbackTimeline(lineIdx, timeline, token, function () {
        handleLineFinished(poem, lineIdx, token);
      });
    };

    // 部分浏览器 onstart 触发较慢，80ms 后兜底启动时间轴
    var safetyTimer = setTimeout(function () {
      if (!timelineStarted && !boundarySupported && !ended && token === activeState.runToken) {
        startScheduledTimeline();
      }
    }, 80);
    activeState.timers.push(safetyTimer);

    // 防止某些设备 speechSynthesis 卡死不触发 onend 的超时保护
    var maxWait = Math.max(timeline.totalMs + 2800, 3500);
    var endGuard = setTimeout(function () {
      if (!ended && token === activeState.runToken) {
        ended = true;
        clearTimers();
        handleLineFinished(poem, lineIdx, token);
      }
    }, maxWait);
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

  function speakLineWithLocalAudio(poem, lineIdx, audioCfg, token) {
    var url = audioCfg.lineUrls[lineIdx];
    var tokens = poem.lines[lineIdx];
    var timeline = buildLineTimeline(tokens, getRate());
    callbacks.onLineStart(lineIdx);

    var audio = new Audio(url);
    activeState.currentAudio = audio;
    audio.playbackRate = activeState.speed === "slow" ? 0.78 : 1.0;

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
    callbacks.onHighlight(-1, -1);

    if (activeState.mode === "follow") {
      activeState.paused = true;
      callbacks.onStateChange({ playing: true, paused: true, lineIdx: lineIdx });
      callbacks.onLinePause(lineIdx, lineIdx >= poem.lines.length - 1);
      return;
    }

    // 整首连读模式
    if (lineIdx + 1 < poem.lines.length) {
      var pauseBetweenLines = activeState.speed === "slow" ? 550 : 380;
      var t = setTimeout(function () {
        if (token !== activeState.runToken) return;
        playLine(poem, lineIdx + 1, token);
      }, pauseBetweenLines);
      activeState.timers.push(t);
    } else {
      activeState.playing = false;
      activeState.paused = false;
      callbacks.onStateChange({ playing: false, paused: false });
      callbacks.onComplete(poem);
    }
  }

  function playLine(poem, lineIdx, token) {
    activeState.lineIdx = lineIdx;
    activeState.paused = false;
    callbacks.onStateChange({ playing: true, paused: false, lineIdx: lineIdx });

    var audioCfg = localAudioRegistry[poem.id];
    if (audioCfg && audioCfg.lineUrls && audioCfg.lineUrls[lineIdx]) {
      speakLineWithLocalAudio(poem, lineIdx, audioCfg, token);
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
    playLine(poem, activeState.lineIdx, token);
  }

  function replayCurrentLine() {
    if (!activeState.poem) return;
    var poem = activeState.poem;
    var idx = activeState.lineIdx;
    stop();
    activeState.poem = poem;
    activeState.playing = true;
    playLine(poem, idx, activeState.runToken);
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
    stop();
    activeState.poem = poem;
    activeState.playing = true;
    playLine(poem, nextIdx, activeState.runToken);
  }

  function setSpeed(speed) {
    activeState.speed = speed === "normal" ? "normal" : "slow";
  }

  function setMode(mode) {
    activeState.mode = mode === "follow" ? "follow" : "continuous";
  }

  /**
   * 点字发音 / 认字卡朗读 / 语音鼓励
   */
  function speakText(text, rateOverride) {
    if (!text) return;
    var rate = typeof rateOverride === "number" ? rateOverride : getRate();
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

  // 预热语音列表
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
    speakText: speakText,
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
