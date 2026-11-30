
  // ── Tasks by voice: the microphone (1.3) ─────────────────
  // In the iPhone app each list's add box has a microphone. Tap it, say the
  // task, and a sheet shows what Do. understood: the task, when it is due,
  // and the list it will go in. Nothing is added until Add is tapped, and
  // each of the three can be put right first.
  //
  // The sound is turned into words by the iPhone itself (see VoiceBridge in
  // the app): it is not recorded, not kept, and not sent to Apple or to Do.
  // A browser has no way to promise that, so the web has no microphone.
  var voiceState = { on: false, from: "", heard: "" };
  function voiceBridge() { return NATIVE ? plug("VoiceBridge") : null; }
  function voiceEl(id) { return document.getElementById(id); }

  function voiceShow(part) {
    ["voice-listening", "voice-result", "voice-problem"].forEach(function (id) {
      voiceEl(id).style.display = id === part ? "" : "none";
    });
  }
  // the lists it can go in, in the order they are on the screen
  function voiceLists() {
    return taskLists().map(function (l) { return { id: l.id, title: l.title }; });
  }
  // what the add box would read from the words as they stand now
  function voicePaintWhen() {
    var text = voiceEl("voice-text").value, read = text.trim() ? parseNaturalDue(text) : null, when = voiceEl("voice-when");
    if (!read) { when.textContent = "No day or time. Say or type one, like “tomorrow at 5 pm”, to be reminded."; when.classList.remove("set"); return; }
    var zone = tzNote(read.due, read.tz);
    when.textContent = "Due " + formatDateTime(read.due) + (zone ? " (" + zone + ")" : "") + (read.rep ? " ↻ " + repLabel(read.rep) : "");
    when.classList.add("set");
  }
  function voiceHeard(text, done) {
    voiceState.heard = text || "";
    if (!done) { voiceEl("voice-words").textContent = voiceState.heard || "…"; return; }
    if (!voiceState.heard.trim()) { voiceProblem("nothing"); return; }
    var lists = voiceLists(), read = voiceRead(voiceState.heard, lists, voiceState.from);
    voiceEl("voice-text").value = read.text;
    var pick = voiceEl("voice-list");
    pick.textContent = "";
    lists.forEach(function (l) {
      var o = document.createElement("option");
      o.value = l.id; o.textContent = l.title;
      pick.appendChild(o);
    });
    pick.value = read.listId;
    if (pick.value !== read.listId && lists.length) pick.value = lists[0].id;
    voiceEl("voice-msg").textContent = "";
    voicePaintWhen();
    voiceShow("voice-result");
  }
  function voiceProblem(code) {
    var words = {
      "nothing": "Nothing was heard. Tap the microphone and say the task.",
      "no-ondevice": "This iPhone cannot turn speech into words by itself for your language yet. Do. never sends your voice anywhere, so it will not listen. Switching on Dictation in Settings › General › Keyboard usually lets the iPhone fetch what it needs.",
      "denied-mic": "The microphone is switched off for Do. Allow it in Settings to add tasks by voice.",
      "denied-speech": "Speech recognition is switched off for Do. Allow it in Settings to add tasks by voice.",
      "busy": "Do. is already listening."
    }[code] || "The microphone could not be started. Try again in a moment.";
    voiceEl("voice-problem-text").textContent = words;
    voiceEl("voice-settings-btn").style.display = (code === "denied-mic" || code === "denied-speech") ? "" : "none";
    voiceShow("voice-problem");
  }
  function voiceListen() {
    var vb = voiceBridge();
    if (!vb) return;
    voiceState.heard = "";
    voiceEl("voice-words").textContent = "…";
    voiceShow("voice-listening");
    voiceState.on = true;
    vb.start({}).then(function () {}, function (err) {
      voiceState.on = false;
      voiceProblem((err && err.code) || "failed");
    });
  }
  function openVoice(listId) {
    var m = voiceEl("voice-modal");
    if (!m || !voiceBridge()) return;
    voiceState.from = listId;
    m.classList.add("show");
    voiceListen();
  }
  function closeVoice() {
    var vb = voiceBridge();
    if (voiceState.on && vb) { voiceState.on = false; Promise.resolve(vb.stop()).catch(function () {}); }
    voiceEl("voice-modal").classList.remove("show");
  }

  (function () {
    var m = voiceEl("voice-modal"), vb = voiceBridge();
    if (!m || !vb) return;
    document.documentElement.classList.add("can-voice");
    if (vb.addListener) {
      vb.addListener("partial", function (e) { if (voiceState.on) voiceHeard(e && e.text, false); });
      vb.addListener("end", function (e) {
        if (!voiceState.on) return;                 // the sheet was closed: what was heard is let go
        voiceState.on = false;
        voiceHeard(e && e.text, true);
      });
    }
    voiceEl("voice-x").addEventListener("click", closeVoice);
    voiceEl("voice-cancel").addEventListener("click", closeVoice);
    var downOutside = false;
    m.addEventListener("pointerdown", function (e) { downOutside = e.target === m; });
    m.addEventListener("click", function (e) { if (e.target === m && downOutside) closeVoice(); downOutside = false; });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && m.classList.contains("show")) closeVoice(); });
    // "Done" ends the listening early; a pause does the same by itself
    voiceEl("voice-done").addEventListener("click", function () { Promise.resolve(vb.stop()).catch(function () {}); });
    voiceEl("voice-again").addEventListener("click", voiceListen);
    voiceEl("voice-retry").addEventListener("click", voiceListen);
    voiceEl("voice-settings-btn").addEventListener("click", function () {
      var cb = plug("CalendarBridge");
      if (cb && typeof cb.openSettings === "function") Promise.resolve(cb.openSettings()).catch(function () {});
    });
    voiceEl("voice-text").addEventListener("input", voicePaintWhen);
    function add() {
      var text = voiceEl("voice-text").value.replace(/\s+/g, " ").trim(), listId = voiceEl("voice-list").value;
      if (!text) { voiceEl("voice-msg").textContent = "There is no task to add yet."; return; }
      var put = panelAdders[listId];
      if (!put) { voiceEl("voice-msg").textContent = "That list is not on this screen. Pick another."; return; }
      var title = "";
      voiceLists().forEach(function (l) { if (l.id === listId) title = l.title; });
      // the sheet goes first: if the plan does not allow adding, the reason and the plans show over the app
      closeVoice();
      if (put(text)) flashStatus("Added to " + (title || "the list") + ".");
    }
    voiceEl("voice-add").addEventListener("click", add);
    voiceEl("voice-text").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); add(); } });
  })();
