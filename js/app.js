(function (global) {
  "use strict";

  var STORAGE_CUSTOM_POEMS = "gushi_kids_custom_poems_v1";
  var STORAGE_STARS = "gushi_kids_stars_v1";
  var ALL_TABS = [
    "全部",
    "启蒙精选",
    "一年级",
    "二年级",
    "三年级",
    "四年级",
    "五年级",
    "六年级",
    "我的添加"
  ];

  var state = {
    builtinPoems: [],
    customPoems: [],
    stars: {}, // { poemId: count }
    activeTab: "全部",
    currentPoem: null,
    showPinyin: true,
    learnMode: false,
    mode: "continuous", // "continuous" | "follow"
    speed: "slow", // "slow" | "normal"
    gateAnswer: 0,
    draftLines: [],
    draftAudioDataUrl: "",
    editingPoemId: null,
    polyTarget: null, // { lineIdx, tokenIdx }
    activeCardPinyin: ""
  };

  function $(id) {
    return document.getElementById(id);
  }

  function loadLocalData() {
    try {
      var rawCustom = localStorage.getItem(STORAGE_CUSTOM_POEMS);
      state.customPoems = rawCustom ? JSON.parse(rawCustom) : [];
    } catch (e) {
      state.customPoems = [];
    }
    try {
      var rawStars = localStorage.getItem(STORAGE_STARS);
      state.stars = rawStars ? JSON.parse(rawStars) : {};
    } catch (e) {
      state.stars = {};
    }
  }

  function saveCustomPoems() {
    try {
      localStorage.setItem(STORAGE_CUSTOM_POEMS, JSON.stringify(state.customPoems));
    } catch (e) {}
  }

  function saveStars() {
    try {
      localStorage.setItem(STORAGE_STARS, JSON.stringify(state.stars));
    } catch (e) {}
  }

  function getAllPoems() {
    return state.builtinPoems.concat(state.customPoems);
  }

  function getTotalStars() {
    var total = 0;
    Object.keys(state.stars).forEach(function (k) {
      total += Number(state.stars[k]) || 0;
    });
    return total;
  }

  function updateStarsBadge() {
    $("totalStarsCount").textContent = String(getTotalStars());
  }

  function loadBuiltinPoems() {
    return fetch("./poems.json")
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        state.builtinPoems = Array.isArray(data.poems) ? data.poems : [];
      })
      .catch(function () {
        // file:// 协议下 fetch 可能被浏览器拦截，降级读取 poems-fallback.js
        if (global.__POEMS_FALLBACK__ && Array.isArray(global.__POEMS_FALLBACK__.poems)) {
          state.builtinPoems = global.__POEMS_FALLBACK__.poems;
        }
      });
  }

  function renderTabs() {
    var container = $("gradeTabs");
    container.innerHTML = "";
    ALL_TABS.forEach(function (tab) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "grade-tab" + (state.activeTab === tab ? " active" : "");
      btn.textContent = tab;
      btn.addEventListener("click", function () {
        state.activeTab = tab;
        renderTabs();
        renderPoemGrid();
      });
      container.appendChild(btn);
    });
  }

  function filterPoemsByTab(tab) {
    var all = getAllPoems();
    if (tab === "全部") return all;
    if (tab === "我的添加") return state.customPoems;
    return all.filter(function (p) {
      if (p.grade === tab) return true;
      if (Array.isArray(p.tags) && p.tags.indexOf(tab) !== -1) return true;
      return false;
    });
  }

  function renderPoemGrid() {
    var grid = $("poemGrid");
    var poems = filterPoemsByTab(state.activeTab);
    grid.innerHTML = "";

    if (poems.length === 0) {
      var empty = document.createElement("div");
      empty.className = "empty-state";
      if (state.activeTab === "我的添加") {
        empty.innerHTML = "<p style='font-size:1.1rem; margin:0 0 8px;'>还没有手动添加的古诗哦</p>" +
          "<p style='margin:0;'>家长可以点击右上角「家长管理」手动录入宝宝喜欢的古诗，自动生成带声调拼音！</p>";
      } else {
        empty.innerHTML = "<p style='font-size:1.1rem; margin:0 0 8px;'>「" + state.activeTab + "」暂无古诗</p>" +
          "<p style='margin:0;'>可使用配套的 <code>scripts/import_poems.py</code> 批量导入部编版大纲古诗到 <code>poems.json</code>。</p>";
      }
      grid.appendChild(empty);
      return;
    }

    poems.forEach(function (poem) {
      var card = document.createElement("button");
      card.type = "button";
      card.className = "poem-card";

      var starCount = state.stars[poem.id] || 0;
      var badgeClass = poem.isCustom ? "poem-badge custom" : "poem-badge";
      var badgeText = poem.isCustom ? "我的添加" : (poem.grade || "精选");
      var authorText = (poem.dynasty ? poem.dynasty + " · " : "") + (poem.author || "佚名");

      card.innerHTML =
        '<div class="poem-card-art">' + global.SvgArt.getSvg(poem.illustration || (poem.isCustom ? "custom" : "spring")) + "</div>" +
        '<div class="poem-card-head">' +
          '<h3 class="poem-card-title">' + escapeHtml(poem.title) + "</h3>" +
          '<span class="poem-card-star">' + (starCount > 0 ? "⭐×" + starCount : "☆") + "</span>" +
        "</div>" +
        '<div class="poem-card-meta">' +
          "<span>" + escapeHtml(authorText) + "</span>" +
          '<span class="' + badgeClass + '">' + escapeHtml(badgeText) + "</span>" +
        "</div>";

      card.addEventListener("click", function () {
        openPoem(poem);
      });
      grid.appendChild(card);
    });
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderHeaderChars(el, text, lineIdx) {
    el.innerHTML = "";
    for (var i = 0; i < text.length; i++) {
      var sp = document.createElement("span");
      sp.className = "header-char";
      sp.dataset.lineIdx = String(lineIdx);
      sp.dataset.tokenIdx = String(i);
      sp.textContent = text[i];
      el.appendChild(sp);
    }
  }

  function openPoem(poem) {
    global.TTSEngine.stop();
    state.currentPoem = poem;
    $("homeView").classList.add("hidden");
    $("readerView").classList.remove("hidden");
    renderHeaderChars($("readerTitle"), poem.title || "", -2);
    var metaText = (poem.dynasty ? "[" + poem.dynasty + "] " : "") + (poem.author || "佚名");
    renderHeaderChars($("readerMeta"), metaText, -1);

    var expEl = $("poemExplanation");
    if (poem.explanation) {
      expEl.textContent = "💡 小故事：" + poem.explanation;
      expEl.classList.remove("hidden");
    } else {
      expEl.classList.add("hidden");
    }

    $("followBar").classList.add("hidden");
    renderPoemLines();
    updatePlayControls();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function backToHome() {
    global.TTSEngine.stop();
    state.currentPoem = null;
    $("readerView").classList.add("hidden");
    $("homeView").classList.remove("hidden");
    renderPoemGrid();
    updateStarsBadge();
  }

  function renderPoemLines() {
    var container = $("poemLinesContainer");
    container.innerHTML = "";
    container.className = "poem-lines" + (state.showPinyin ? "" : " pinyin-hidden");

    if (!state.currentPoem) return;

    state.currentPoem.lines.forEach(function (line, lineIdx) {
      var lineDiv = document.createElement("div");
      lineDiv.className = "poem-line";
      lineDiv.dataset.lineIdx = String(lineIdx);

      line.forEach(function (token, tokenIdx) {
        if (token.isPunctuation) {
          var pSpan = document.createElement("span");
          pSpan.className = "punct-cell";
          pSpan.textContent = token.char;
          lineDiv.appendChild(pSpan);
          return;
        }

        var cell = document.createElement("div");
        cell.className = "char-cell";
        cell.dataset.lineIdx = String(lineIdx);
        cell.dataset.tokenIdx = String(tokenIdx);

        var pySpan = document.createElement("span");
        pySpan.className = "char-pinyin";
        pySpan.textContent = token.pinyin || "";

        var hzSpan = document.createElement("span");
        hzSpan.className = "char-hanzi";
        hzSpan.textContent = token.char;

        cell.appendChild(pySpan);
        cell.appendChild(hzSpan);

        attachCharInteraction(cell, token, lineIdx, tokenIdx);
        lineDiv.appendChild(cell);
      });

      container.appendChild(lineDiv);
    });
  }

  function attachCharInteraction(cell, token, lineIdx, tokenIdx) {
    var pressTimer = null;
    var longPressed = false;

    function startPress() {
      longPressed = false;
      pressTimer = setTimeout(function () {
        longPressed = true;
        openCharCard(token.char, token.pinyin);
      }, 500);
    }

    function cancelPress() {
      if (pressTimer) {
        clearTimeout(pressTimer);
        pressTimer = null;
      }
    }

    cell.addEventListener("pointerdown", startPress);
    cell.addEventListener("pointerup", cancelPress);
    cell.addEventListener("pointerleave", cancelPress);
    cell.addEventListener("pointercancel", cancelPress);

    cell.addEventListener("click", function () {
      if (longPressed) return;
      if (state.learnMode) {
        openCharCard(token.char, token.pinyin);
        return;
      }
      // 点字发音 + 短暂高亮（优先播放单字预生成 MP3，未命中自动降级本地 TTS）
      global.TTSEngine.stop();
      highlightCell(lineIdx, tokenIdx);
      global.TTSEngine.speakChar(token.char, token.pinyin);
      setTimeout(function () {
        if (!global.TTSEngine.getState().playing) {
          highlightCell(-99, -1);
        }
      }, 750);
    });
  }

  function highlightCell(lineIdx, tokenIdx) {
    var prev = document.querySelectorAll(".char-cell.highlighted, .header-char.highlighted");
    for (var i = 0; i < prev.length; i++) {
      prev[i].classList.remove("highlighted");
    }
    var prevLines = document.querySelectorAll(".poem-line.active-line");
    for (var j = 0; j < prevLines.length; j++) {
      prevLines[j].classList.remove("active-line");
    }

    if (lineIdx < -2) return;
    if (lineIdx === -2 || lineIdx === -1) {
      if (tokenIdx >= 0) {
        var hTarget = document.querySelector(
          '.header-char[data-line-idx="' + lineIdx + '"][data-token-idx="' + tokenIdx + '"]'
        );
        if (hTarget) hTarget.classList.add("highlighted");
      }
      return;
    }

    var lineEl = document.querySelector('.poem-line[data-line-idx="' + lineIdx + '"]');
    if (lineEl) lineEl.classList.add("active-line");

    if (tokenIdx >= 0) {
      var target = document.querySelector(
        '.char-cell[data-line-idx="' + lineIdx + '"][data-token-idx="' + tokenIdx + '"]'
      );
      if (target) target.classList.add("highlighted");
    }
  }

  function updatePlayControls() {
    var tts = global.TTSEngine.getState();
    $("playBtnIcon").textContent = tts.playing ? "⏹" : "▶";
    $("playBtnLabel").textContent = tts.playing ? "停止朗读" : "开始朗读";
    $("modeBtnLabel").textContent = state.mode === "continuous" ? "模式：整首连读" : "模式：一句一跟读";
    $("speedBtnLabel").textContent = state.speed === "slow" ? "语速：慢速 (0.8x)" : "语速：正常 (1.0x)";
    $("togglePinyinLabel").textContent = state.showPinyin ? "隐藏拼音" : "显示拼音";
    $("togglePinyinBtn").classList.toggle("active", state.showPinyin);
    $("toggleLearnModeLabel").textContent = state.learnMode ? "认字模式：开" : "认字模式：关";
    $("toggleLearnModeBtn").classList.toggle("active", state.learnMode);
  }

  /* ==================== 田字格认字卡 ==================== */
  function openCharCard(ch, pinyin) {
    global.TTSEngine.stop();
    state.activeCardPinyin = pinyin || "";
    $("cardHanzi").textContent = ch;
    $("cardPinyin").textContent = pinyin || "（暂无注音）";

    var words = global.WordDict.getWords(ch);
    var wordsSec = $("cardWordsSection");
    var wordsList = $("cardWordsList");
    wordsList.innerHTML = "";

    if (words.length > 0) {
      wordsSec.classList.remove("hidden");
      words.forEach(function (w) {
        var chip = document.createElement("button");
        chip.type = "button";
        chip.className = "word-chip";
        chip.innerHTML = "<span>🔊</span><span>" + escapeHtml(w) + "</span>";
        chip.addEventListener("click", function () {
          global.TTSEngine.speakText(w);
        });
        wordsList.appendChild(chip);
      });
    } else {
      // 未收录生僻字自动降级：仅展示田字格大字 + 拼音 + 单独朗读，不报错
      wordsSec.classList.add("hidden");
    }

    $("charCardModal").classList.remove("hidden");
    global.TTSEngine.speakChar(ch, pinyin);
  }

  /* ==================== 家长入口保护 ==================== */
  function setupParentGate() {
    var entryBtn = $("parentEntryBtn");
    var holdTimer = null;
    var triggeredByHold = false;

    entryBtn.addEventListener("pointerdown", function () {
      triggeredByHold = false;
      entryBtn.classList.add("pressing");
      holdTimer = setTimeout(function () {
        triggeredByHold = true;
        entryBtn.classList.remove("pressing");
        openParentManager();
      }, 2000);
    });

    function clearHold() {
      entryBtn.classList.remove("pressing");
      if (holdTimer) {
        clearTimeout(holdTimer);
        holdTimer = null;
      }
    }

    entryBtn.addEventListener("pointerup", clearHold);
    entryBtn.addEventListener("pointerleave", clearHold);
    entryBtn.addEventListener("pointercancel", clearHold);

    entryBtn.addEventListener("click", function () {
      if (triggeredByHold) return;
      openMathGate();
    });
  }

  function openMathGate() {
    var a = 12 + Math.floor(Math.random() * 18); // 12..29
    var b = 11 + Math.floor(Math.random() * 15); // 11..25
    state.gateAnswer = a * b;
    $("gateQuestionLabel").textContent = "请计算：" + a + " × " + b + " = ?";
    $("gateAnswerInput").value = "";
    $("gateErrorMsg").classList.add("hidden");
    $("parentGateModal").classList.remove("hidden");
    setTimeout(function () {
      $("gateAnswerInput").focus();
    }, 50);
  }

  /* ==================== 家长管理与多音字校对 ==================== */
  function openParentManager() {
    $("parentGateModal").classList.add("hidden");
    $("parentManagerModal").classList.remove("hidden");
    renderCustomPoemList();
  }

  function updateVoiceUI() {
    var hasAudio = !!state.draftAudioDataUrl;
    $("previewVoiceBtn").classList.toggle("hidden", !hasAudio);
    $("clearVoiceBtn").classList.toggle("hidden", !hasAudio);
    $("recordStatusText").textContent = hasAudio ? "已录制家长配音（播放时优先使用）" : "";
  }

  function resetParentForm() {
    state.editingPoemId = null;
    state.draftLines = [];
    state.draftAudioDataUrl = "";
    $("inputPoemTitle").value = "";
    $("inputPoemDynasty").value = "";
    $("inputPoemAuthor").value = "";
    $("inputPoemBody").value = "";
    $("inputPoemExp").value = "";
    $("pinyinPreviewBox").classList.add("hidden");
    $("cancelEditPoemBtn").classList.add("hidden");
    updateVoiceUI();
  }

  function generateDraftFromBody() {
    var body = $("inputPoemBody").value.trim();
    if (!body) {
      alert("请先输入古诗正文！");
      return false;
    }
    state.draftLines = global.OfflinePinyin.annotateText(body);
    renderDraftPreview();
    return true;
  }

  function renderDraftPreview() {
    var box = $("pinyinPreviewBox");
    var container = $("pinyinPreviewLines");
    container.innerHTML = "";

    if (!state.draftLines || state.draftLines.length === 0) {
      box.classList.add("hidden");
      return;
    }

    box.classList.remove("hidden");
    state.draftLines.forEach(function (line, lineIdx) {
      var lineDiv = document.createElement("div");
      lineDiv.style.marginBottom = "8px";

      line.forEach(function (tk, tokenIdx) {
        if (tk.isPunctuation) {
          var p = document.createElement("span");
          p.textContent = tk.char;
          p.style.fontSize = "1.4rem";
          p.style.margin = "0 4px";
          lineDiv.appendChild(p);
          return;
        }
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "preview-char-btn" +
          (tk.unknown && !tk.pinyin ? " unknown" : tk.isPolyphone ? " polyphone" : "");
        btn.innerHTML =
          '<span class="preview-py">' + escapeHtml(tk.pinyin || "?") + "</span>" +
          '<span class="preview-hz">' + escapeHtml(tk.char) + "</span>";
        btn.addEventListener("click", function () {
          openPolyphoneEditor(lineIdx, tokenIdx);
        });
        lineDiv.appendChild(btn);
      });

      container.appendChild(lineDiv);
    });
  }

  function openPolyphoneEditor(lineIdx, tokenIdx) {
    var tk = state.draftLines[lineIdx][tokenIdx];
    state.polyTarget = { lineIdx: lineIdx, tokenIdx: tokenIdx };
    $("polyCharDisplay").textContent = tk.char;
    $("polyCustomInput").value = tk.pinyin || "";

    var candBox = $("polyCandidatesList");
    candBox.innerHTML = "";
    var info = global.OfflinePinyin.lookup(tk.char);
    var cands = (tk.candidates && tk.candidates.length) ? tk.candidates : info.candidates;

    cands.forEach(function (py) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "word-chip";
      btn.textContent = py;
      btn.addEventListener("click", function () {
        applyPolyphoneValue(py);
      });
      candBox.appendChild(btn);
    });

    $("polyphoneModal").classList.remove("hidden");
  }

  function applyPolyphoneValue(rawPy) {
    if (!state.polyTarget) return;
    var normalized = global.OfflinePinyin.normalizeToneInput(rawPy);
    var target = state.draftLines[state.polyTarget.lineIdx][state.polyTarget.tokenIdx];
    target.pinyin = normalized;
    target.unknown = !normalized;
    $("polyphoneModal").classList.add("hidden");
    renderDraftPreview();
  }

  function saveCurrentCustomPoem() {
    var title = $("inputPoemTitle").value.trim();
    if (!title) {
      alert("请输入诗名！");
      return;
    }
    if (!state.draftLines || state.draftLines.length === 0) {
      if (!generateDraftFromBody()) return;
    }

    var cleanLines = state.draftLines.map(function (line) {
      return line.map(function (tk) {
        if (tk.isPunctuation) {
          return { char: tk.char, pinyin: "", isPunctuation: true };
        }
        return { char: tk.char, pinyin: tk.pinyin || "" };
      });
    });

    var poemObj = {
      id: state.editingPoemId || ("custom-" + Date.now()),
      title: title,
      dynasty: $("inputPoemDynasty").value.trim(),
      author: $("inputPoemAuthor").value.trim() || "佚名",
      grade: "我的添加",
      tags: ["我的添加"],
      illustration: "custom",
      explanation: $("inputPoemExp").value.trim(),
      customAudioDataUrl: state.draftAudioDataUrl || "",
      isCustom: true,
      lines: cleanLines
    };

    if (state.editingPoemId) {
      var idx = state.customPoems.findIndex(function (p) { return p.id === state.editingPoemId; });
      if (idx !== -1) state.customPoems[idx] = poemObj;
      else state.customPoems.push(poemObj);
    } else {
      state.customPoems.push(poemObj);
    }

    saveCustomPoems();
    resetParentForm();
    renderCustomPoemList();
    renderPoemGrid();
    alert("保存成功！已添加到「我的添加」分类中。");
  }

  function renderCustomPoemList() {
    var list = $("customPoemList");
    list.innerHTML = "";
    if (state.customPoems.length === 0) {
      list.innerHTML = '<p class="brand-sub">暂无自定义古诗。</p>';
      return;
    }
    state.customPoems.forEach(function (p) {
      var item = document.createElement("div");
      item.className = "custom-poem-item";
      item.innerHTML =
        "<div><strong>" + escapeHtml(p.title) + "</strong> · " +
        escapeHtml((p.dynasty ? p.dynasty + " " : "") + (p.author || "")) + "</div>";

      var actions = document.createElement("div");
      actions.style.display = "flex";
      actions.style.gap = "8px";

      var editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "mini-btn";
      editBtn.textContent = "编辑";
      editBtn.addEventListener("click", function () {
        loadPoemIntoForm(p);
      });

      var delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "mini-btn danger";
      delBtn.textContent = "删除";
      delBtn.addEventListener("click", function () {
        if (!confirm("确定要删除《" + p.title + "》吗？")) return;
        state.customPoems = state.customPoems.filter(function (x) { return x.id !== p.id; });
        saveCustomPoems();
        renderCustomPoemList();
        renderPoemGrid();
      });

      actions.appendChild(editBtn);
      actions.appendChild(delBtn);
      item.appendChild(actions);
      list.appendChild(item);
    });
  }

  function loadPoemIntoForm(p) {
    state.editingPoemId = p.id;
    $("inputPoemTitle").value = p.title || "";
    $("inputPoemDynasty").value = p.dynasty || "";
    $("inputPoemAuthor").value = p.author || "";
    $("inputPoemExp").value = p.explanation || "";
    $("inputPoemBody").value = p.lines.map(function (line) {
      return line.map(function (t) { return t.char; }).join("");
    }).join("\n");
    state.draftLines = JSON.parse(JSON.stringify(p.lines));
    state.draftAudioDataUrl = p.customAudioDataUrl || "";
    renderDraftPreview();
    updateVoiceUI();
    $("cancelEditPoemBtn").classList.remove("hidden");
  }

  function initToneHelper() {
    var tones = ["ā", "á", "ǎ", "à", "ō", "ó", "ǒ", "ò", "ē", "é", "ě", "è", "ī", "í", "ǐ", "ì", "ū", "ú", "ǔ", "ù", "ǖ", "ǘ", "ǚ", "ǜ"];
    var bar = $("toneHelperBar");
    tones.forEach(function (ch) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "tone-btn";
      b.textContent = ch;
      b.addEventListener("click", function () {
        var inp = $("polyCustomInput");
        inp.value += ch;
        inp.focus();
      });
      bar.appendChild(b);
    });
  }

  function bindEvents() {
    $("backHomeBtn").addEventListener("click", backToHome);

    $("togglePinyinBtn").addEventListener("click", function () {
      state.showPinyin = !state.showPinyin;
      $("poemLinesContainer").classList.toggle("pinyin-hidden", !state.showPinyin);
      updatePlayControls();
    });

    $("toggleLearnModeBtn").addEventListener("click", function () {
      state.learnMode = !state.learnMode;
      updatePlayControls();
    });

    $("playBtn").addEventListener("click", function () {
      var tts = global.TTSEngine.getState();
      if (tts.playing) {
        global.TTSEngine.stop();
        $("followBar").classList.add("hidden");
      } else if (state.currentPoem) {
        $("followBar").classList.add("hidden");
        global.TTSEngine.startPoem(state.currentPoem, {
          mode: state.mode,
          speed: state.speed,
          startLine: 0
        });
      }
      updatePlayControls();
    });

    $("modeBtn").addEventListener("click", function () {
      state.mode = state.mode === "continuous" ? "follow" : "continuous";
      global.TTSEngine.setMode(state.mode);
      if (state.mode === "continuous") {
        $("followBar").classList.add("hidden");
      }
      updatePlayControls();
    });

    $("speedBtn").addEventListener("click", function () {
      state.speed = state.speed === "slow" ? "normal" : "slow";
      global.TTSEngine.setSpeed(state.speed);
      updatePlayControls();
    });

    $("replayLineBtn").addEventListener("click", function () {
      $("followBar").classList.add("hidden");
      global.TTSEngine.replayCurrentLine();
    });

    $("nextLineBtn").addEventListener("click", function () {
      $("followBar").classList.add("hidden");
      global.TTSEngine.nextLine();
    });

    // 认字卡弹窗
    $("closeCharCardBtn").addEventListener("click", function () {
      $("charCardModal").classList.add("hidden");
    });
    $("cardSpeakCharBtn").addEventListener("click", function () {
      global.TTSEngine.speakChar($("cardHanzi").textContent, state.activeCardPinyin);
    });

    // 星星奖励弹窗
    $("starCloseBtn").addEventListener("click", function () {
      $("starModal").classList.add("hidden");
    });
    $("starReplayBtn").addEventListener("click", function () {
      $("starModal").classList.add("hidden");
      if (state.currentPoem) {
        global.TTSEngine.startPoem(state.currentPoem, {
          mode: state.mode,
          speed: state.speed,
          startLine: 0
        });
      }
    });

    // 家长验证弹窗
    $("closeGateBtn").addEventListener("click", function () {
      $("parentGateModal").classList.add("hidden");
    });
    $("gateSubmitBtn").addEventListener("click", function () {
      var val = parseInt($("gateAnswerInput").value, 10);
      if (val === state.gateAnswer) {
        openParentManager();
      } else {
        $("gateErrorMsg").textContent = "算错啦，请再算一算哦！";
        $("gateErrorMsg").classList.remove("hidden");
      }
    });
    $("gateAnswerInput").addEventListener("keydown", function (e) {
      if (e.key === "Enter") $("gateSubmitBtn").click();
    });

    // 家长管理弹窗
    $("closeParentManagerBtn").addEventListener("click", function () {
      $("parentManagerModal").classList.add("hidden");
    });
    $("generatePreviewBtn").addEventListener("click", generateDraftFromBody);
    $("saveCustomPoemBtn").addEventListener("click", saveCurrentCustomPoem);
    $("cancelEditPoemBtn").addEventListener("click", resetParentForm);

    // 多音字弹窗
    $("closePolyphoneBtn").addEventListener("click", function () {
      $("polyphoneModal").classList.add("hidden");
    });
    $("polyApplyBtn").addEventListener("click", function () {
      applyPolyphoneValue($("polyCustomInput").value);
    });

    // TTS 回调
    global.TTSEngine.setCallbacks({
      onHighlight: highlightCell,
      onLineStart: function (lineIdx) {
        highlightCell(lineIdx, -1);
      },
      onLinePause: function (lineIdx, isLast) {
        $("followHintText").textContent = isLast ? "最后一句读完啦！" : "跟着读一读这一句吧！";
        $("nextLineLabel").textContent = isLast ? "完成啦 ⭐" : "下一句";
        $("followBar").classList.remove("hidden");
      },
      onComplete: function (poem) {
        $("followBar").classList.add("hidden");
        updatePlayControls();
        if (!poem) return;
        state.stars[poem.id] = (state.stars[poem.id] || 0) + 1;
        saveStars();
        updateStarsBadge();
        $("starModalMsg").textContent = "你完整读完了《" + poem.title + "》，获得 1 颗小星星！";
        $("starModal").classList.remove("hidden");
        global.TTSEngine.speakText("太棒了！你读完了一首古诗，获得一颗小星星！", 0.95);
      },
      onStateChange: updatePlayControls
    });
  }

  function setupVoiceRecorder() {
    var recBtn = $("recordVoiceBtn");
    var previewBtn = $("previewVoiceBtn");
    var clearBtn = $("clearVoiceBtn");
    var statusEl = $("recordStatusText");
    var mediaRecorder = null;
    var chunks = [];
    var previewAudio = null;

    recBtn.addEventListener("click", function () {
      if (mediaRecorder && mediaRecorder.state === "recording") {
        mediaRecorder.stop();
        recBtn.textContent = "🎙 录制我的声音";
        statusEl.textContent = "正在保存录音...";
        return;
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === "undefined") {
        alert("当前设备/浏览器不支持麦克风录音，保存后将自动使用系统语音朗读。");
        return;
      }

      navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
        chunks = [];
        mediaRecorder = new MediaRecorder(stream);
        mediaRecorder.ondataavailable = function (e) {
          if (e.data && e.data.size > 0) chunks.push(e.data);
        };
        mediaRecorder.onstop = function () {
          stream.getTracks().forEach(function (t) { t.stop(); });
          var blob = new Blob(chunks, { type: mediaRecorder.mimeType || "audio/webm" });
          var reader = new FileReader();
          reader.onloadend = function () {
            state.draftAudioDataUrl = reader.result || "";
            updateVoiceUI();
          };
          reader.readAsDataURL(blob);
        };
        mediaRecorder.start();
        recBtn.textContent = "⏹ 停止录音";
        statusEl.textContent = "正在录音中，请朗读整首古诗...";
      }).catch(function () {
        alert("无法访问麦克风，请检查系统录音权限（未录音将自动使用系统语音朗读）。");
      });
    });

    previewBtn.addEventListener("click", function () {
      if (!state.draftAudioDataUrl) return;
      if (previewAudio) {
        previewAudio.pause();
        previewAudio = null;
      }
      previewAudio = new Audio(state.draftAudioDataUrl);
      previewAudio.play().catch(function () {});
    });

    clearBtn.addEventListener("click", function () {
      if (previewAudio) {
        previewAudio.pause();
        previewAudio = null;
      }
      state.draftAudioDataUrl = "";
      updateVoiceUI();
    });
  }

  function init() {
    loadLocalData();
    updateStarsBadge();
    setupParentGate();
    setupVoiceRecorder();
    initToneHelper();
    bindEvents();

    loadBuiltinPoems().then(function () {
      renderTabs();
      renderPoemGrid();
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})(window);
