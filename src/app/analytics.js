  // ── Steps worth telling the ad networks (1.7) ────────────
  // A handful of moments in the funnel (the tour finished, the first task,
  // the plans screen) are passed to AppsFlyer through AnalyticsBridge, so
  // Meta, TikTok and Google can look for more people like the ones who
  // stayed. Installs and purchases are reported from Swift itself.
  //
  // The rule this file exists to keep: NOTHING TYPED IN DO. EVER LEAVES
  // THROUGH HERE. An event is a fixed name written in the code, with plain
  // numbers and true/false beside it. No task text, no list or note, no
  // name, no list title, no date someone set. countStep() refuses any value that
  // is not a number, a true/false or one of the short fixed words below, and
  // Swift has its own allow-list of names on top.
  //
  // countStep() is called at every step of the funnel (see the callers); only
  // the names in TO_ADS go anywhere today. Only in the iPhone app, and only
  // once a real AppsFlyer key is in Info.plist: until then Swift drops them.
  var countStep = (function () {
    // words a value may be, beside numbers and true/false
    var WORDS = { personal: 1, team: 1, tour: 1, news: 1, custom: 1, builtin: 1, shared: 1,
                  free: 1, subscribed: 1, lifetime: 1, monthly: 1, yearly: 1 };
    // the steps the ad networks hear about; Swift has the same list
    var TO_ADS = { onboarding_finished: 1, first_task_added: 1, task_added: 1,
                   list_created: 1, paywall_viewed: 1 };

    function clean(values) {
      var out = {};
      Object.keys(values || {}).forEach(function (k) {
        var v = values[k];
        if (typeof v === "number" && isFinite(v)) out[k] = v;
        else if (typeof v === "boolean") out[k] = v;
        else if (typeof v === "string" && WORDS[v]) out[k] = v;
      });
      return out;
    }

    return function countStep(name, values) {
      if (!NATIVE || !TO_ADS[name]) return;
      var bridge = plug("AnalyticsBridge");
      if (bridge && bridge.log) bridge.log({ name: name, values: clean(values) }).catch(function () {});
    };
  })();

