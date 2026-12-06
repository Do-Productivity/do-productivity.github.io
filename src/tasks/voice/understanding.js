
  // ── Tasks by voice: what the words mean (1.3) ────────────
  // Somebody says "add meeting with Sam tomorrow at 5 pm in Personal". The
  // iPhone turns the sound into those words; this works out what they ask
  // for: the task, and which list. The day and the time are left in the
  // task's words, because the add box already reads those and says what it
  // read. Nothing here adds anything: the answer is shown first.
  //
  // A list is only taken from the words when they clearly name one: "in
  // Personal" or "to the Shopping list" where a sentence ends, never a
  // list's name that merely appears in the task ("email the Business plan").
  function voiceNorm(s) {
    // "Home & family" is said "home and family"
    return String(s || "").toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  }
  // lists: [{ id, title }] ; fallbackId: the list whose microphone was tapped
  function voiceRead(spoken, lists, fallbackId, now) {
    var said = String(spoken || "").replace(/\s+/g, " ").trim().replace(/[.!?]+$/, "").trim();
    // "add", "add a task to", "new reminder", "remind me to": the asking, not the task
    var lead = /^(?:please\s+)?(?:add\s+(?:(?:a|an|another)\s+)?(?:(?:new\s+)?(?:task|to-?do|to\s+do|todo|reminder|item)\b[:,]?\s*(?:(?:called|named|saying|to)\s+)?)?|(?:create|make|new)\s+(?:(?:a|an|another)\s+)?(?:new\s+)?(?:task|to-?do|to\s+do|todo|reminder|item)\b[:,]?\s*(?:(?:called|named|saying|to)\s+)?|remind\s+me\s+(?:to\s+)?)/i;
    var body = said.replace(lead, "");
    var asked = body !== said;
    if (!body.trim()) { body = said; asked = false; }

    var words = [], re = /\S+/g, m;
    while ((m = re.exec(body))) words.push({ w: voiceNorm(m[0]), a: m.index, b: m.index + m[0].length });
    function cut(from, to) {              // the sentence without words from..to
      return (body.slice(0, words[from].a) + " " + body.slice(words[to - 1].b))
        .replace(/\s+/g, " ").replace(/\s+([,;:])/g, "$1").replace(/^[\s,;:]+|[\s,;:]+$/g, "");
    }
    var best = null;
    (lists || []).forEach(function (list) {
      var name = voiceNorm(list.title).split(" ").filter(Boolean), n = name.length;
      if (!n) return;
      for (var i = 0; i + n <= words.length; i++) {
        var hit = true;
        for (var j = 0; j < n; j++) if (words[i + j].w !== name[j]) { hit = false; break; }
        if (!hit) continue;
        var end = i + n, start = i, det = false, prep = "";
        var listWord = end < words.length && (words[end].w === "list" || words[end].w === "lists");
        if (listWord) end++;
        if (start > 0 && (words[start - 1].w === "my" || words[start - 1].w === "the")) { start--; det = true; }
        if (start > 0 && /^(in|into|to|on|under)$/.test(words[start - 1].w)) { prep = words[start - 1].w; start--; }
        if (start === 0) continue;                          // nothing would be left to do
        var atEnd = end === words.length, ok = false;
        if (!prep) ok = listWord && atEnd;                                      // "... personal list"
        else if (prep === "on") ok = listWord;                                  // "on my work list"
        else if (prep === "to") ok = listWord || (atEnd && (asked || det));     // "add milk to groceries"
        else {                                                                  // in, into, under
          ok = atEnd || listWord;
          if (!ok) {
            // "meeting in personal tomorrow at 5 pm": all that follows is the day and the time
            var before = voiceNorm(body.slice(0, words[start].a));
            var read = parseNaturalDue(cut(start, end), now);
            ok = !!read && voiceNorm(read.text) === before;
          }
        }
        if (!ok) continue;
        if (!best || end > best.end || (end === best.end && n > best.n)) best = { id: list.id, start: start, end: end, n: n };
      }
    });
    var text = best ? cut(best.start, best.end) : body.trim();
    if (!text) { text = body.trim(); best = null; }
    text = text.charAt(0).toUpperCase() + text.slice(1);
    return { text: text, listId: best ? best.id : fallbackId, named: !!best };
  }
