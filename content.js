(function() {
  "use strict";
  let settings = Object.assign({}, LGX_DEFAULTS);
  let currentCanvas = null;
  let currentRound = null;
  let roundStart = 0;
  let rafId = 0;
  let overlay = null;
  function alive() {
    try {
      return !!(chrome.runtime && chrome.runtime.id);
    } catch (e) {
      return false;
    }
  }
  const store = {
    get(keys, cb) {
      if (!alive()) return;
      try {
        chrome.storage.local.get(keys, r => {
          if (alive()) cb(r);
        });
      } catch (e) {}
    },
    set(obj) {
      if (!alive()) return;
      try {
        chrome.storage.local.set(obj);
      } catch (e) {}
    }
  };
  function loaded(s) {
    settings = Object.assign({}, LGX_DEFAULTS, s);
    syncPanels();
    applyStatic();
  }
  store.get(null, local => {
    if (local && local.lgxSaved) {
      loaded(local);
      return;
    }
    let legacy = null;
    try {
      legacy = chrome.storage.sync;
    } catch (e) {}
    if (!legacy) {
      loaded(local || {});
      return;
    }
    try {
      legacy.get(LGX_DEFAULTS, old => {
        if (!alive()) return;
        const s = Object.assign({}, LGX_DEFAULTS, old || {}, local || {}, {
          lgxSaved: true
        });
        store.set(s);
        loaded(s);
      });
    } catch (e) {
      loaded(local || {});
    }
  });
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !alive()) return;
      for (const k in changes) settings[k] = changes[k].newValue;
      if (party.role === "host") schedulePublish();
      syncPanels();
      applyStatic();
    });
  } catch (e) {}
  function save(key, value) {
    if (party.role === "guest") return;
    settings[key] = value;
    store.set({
      [key]: value,
      lgxSaved: true
    });
    if (party.role === "host") schedulePublish();
  }
  const RELAY = "https://ntfy.sh/";
  const SYNC_KEYS = LGX_OPTIONS.map(o => o.key).concat([ "blurSeconds" ], Object.values(LGX_NUM_FIELDS).map(f => f.key));
  let party = {
    id: null,
    role: null
  };
  let hostSettings = null;
  let stream = null;
  let publishTimer = 0;
  function getPartyId() {
    const m = location.pathname.match(/^\/guessr\/(?:multiplayer|duels)\/([A-Za-z0-9_-]{8,})/);
    return m ? m[1] : null;
  }
  function topicFor(id) {
    return "lgx-party-" + id;
  }
  function isHostLabel(el) {
    return el.childElementCount === 0 && el.textContent.trim().toLowerCase() === "host";
  }
  function detectRole() {
    const me = document.querySelector('li[aria-current="true"]');
    if (!me) return null;
    const list = me.parentElement;
    if (!list || ![ ...list.querySelectorAll("span") ].some(isHostLabel)) return null;
    return [ ...me.querySelectorAll("span") ].some(isHostLabel) ? "host" : "guest";
  }
  function pickSync(src) {
    const out = {};
    for (const k of SYNC_KEYS) out[k] = src[k];
    return out;
  }
  function sanitize(obj) {
    const out = {};
    for (const o of LGX_OPTIONS) out[o.key] = obj[o.key] === true;
    const bs = Number(obj.blurSeconds);
    out.blurSeconds = isFinite(bs) ? Math.min(600, Math.max(0, bs)) : LGX_DEFAULTS.blurSeconds;
    for (const f of Object.values(LGX_NUM_FIELDS)) out[f.key] = lgxClampField(f, obj[f.key]);
    return out;
  }
  function schedulePublish(delay) {
    clearTimeout(publishTimer);
    publishTimer = setTimeout(publish, delay == null ? 300 : delay);
  }
  function publish() {
    if (party.role !== "host" || !party.id) return;
    fetch(RELAY + topicFor(party.id), {
      method: "POST",
      body: JSON.stringify({
        v: 1,
        s: pickSync(settings)
      })
    }).catch(() => {});
  }
  function openStream(id) {
    if (stream && stream.lgxId === id) return;
    closeStream();
    stream = new EventSource(RELAY + topicFor(id) + "/sse?since=all");
    stream.lgxId = id;
    stream.onmessage = e => {
      try {
        const msg = JSON.parse(JSON.parse(e.data).message);
        if (msg && msg.v === 1 && msg.s) {
          hostSettings = sanitize(msg.s);
          syncPanels();
          applyStatic();
        }
      } catch (_) {}
    };
  }
  function closeStream() {
    if (stream) {
      stream.close();
      stream = null;
    }
  }
  function updateParty() {
    const id = getPartyId();
    if (id !== party.id) {
      party = {
        id: id,
        role: id ? sessionStorage.getItem("lgx-role-" + id) : null
      };
      hostSettings = null;
      closeStream();
      syncPanels();
    }
    if (!id) return;
    const role = detectRole();
    if (role && role !== party.role) {
      party.role = role;
      sessionStorage.setItem("lgx-role-" + id, role);
      if (role === "host") {
        closeStream();
        hostSettings = null;
        schedulePublish(0);
      }
      syncPanels();
    }
    if (party.role === "guest") openStream(id);
  }
  function eff() {
    if (party.role === "guest") return Object.assign({}, LGX_DEFAULTS, hostSettings || {});
    return settings;
  }
  let pop = null;
  let popAnchor = null;
  function buildPop() {
    const p = document.createElement("div");
    p.className = "lgx-pop";
    p.setAttribute("data-lgx", "panel");
    p.hidden = true;
    const head = document.createElement("div");
    head.className = "lgx-pop-head";
    head.innerHTML = '<span>Modifiers</span>';
    const reset = document.createElement("button");
    reset.type = "button";
    reset.className = "lgx-reset";
    reset.textContent = "Turn all off";
    reset.addEventListener("click", () => {
      for (const o of LGX_OPTIONS) if (settings[o.key]) save(o.key, false);
      syncPanels();
    });
    head.appendChild(reset);
    p.appendChild(head);
    const list = document.createElement("div");
    list.className = "lgx-list";
    for (const opt of LGX_OPTIONS) {
      const row = document.createElement("div");
      row.className = "lgx-row";
      row.addEventListener("mouseenter", () => showPreview(opt.key, row));
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.className = "lgx-switch";
      cb.dataset.key = opt.key;
      cb.addEventListener("change", () => {
        save(opt.key, cb.checked);
        syncPanels();
      });
      const txt = document.createElement("span");
      txt.className = "lgx-name";
      txt.textContent = opt.label;
      row.append(cb, txt);
      if (LGX_NUM_FIELDS[opt.key]) row.appendChild(buildNumField(LGX_NUM_FIELDS[opt.key], opt.key, row));
      list.appendChild(row);
      const sub = LGX_SUB_FIELDS[opt.key];
      if (sub) {
        const line = document.createElement("label");
        line.className = "lgx-sub";
        line.dataset.subOf = opt.key;
        line.title = sub.title;
        line.addEventListener("mouseenter", () => showPreview(opt.key, line));
        const name = document.createElement("span");
        name.className = "lgx-name";
        name.textContent = sub.label;
        line.append(name, buildNumField(sub, opt.key, line));
        list.appendChild(line);
      }
    }
    p.appendChild(list);
    const role = document.createElement("div");
    role.className = "lgx-role";
    p.appendChild(role);
    p.addEventListener("mouseleave", hidePreview);
    p.addEventListener("keydown", e => {
      if (e.key === "Escape") closePop();
      e.stopPropagation();
    });
    document.body.appendChild(p);
    return p;
  }
  const SLIDER_STEPS = 1e3;
  function toSlider(f, v) {
    v = lgxClampField(f, v);
    if (f.log) return Math.round(Math.log(v / f.min) / Math.log(f.max / f.min) * SLIDER_STEPS);
    return v;
  }
  function fromSlider(f, p) {
    if (!f.log) return lgxClampField(f, p);
    const v = f.min * Math.pow(f.max / f.min, Number(p) / SLIDER_STEPS);
    const q = v < 1 ? 100 : v < 10 ? 10 : 1;
    return lgxClampField(f, Math.round(v * q) / q);
  }
  function unitOf(f) {
    return f.unit === "per side" ? "/side" : f.unit;
  }
  function buildNumField(f, optKey, row) {
    const box = document.createElement("span");
    box.className = "lgx-num";
    const inp = document.createElement("input");
    inp.type = "range";
    inp.className = "lgx-range";
    if (f.log) {
      inp.min = "0";
      inp.max = String(SLIDER_STEPS);
      inp.step = "1";
    } else {
      inp.min = String(f.min);
      inp.max = String(f.max);
      inp.step = f.decimals ? String(Math.pow(10, -f.decimals)) : "1";
    }
    inp.dataset.numKey = f.key;
    inp.title = f.title;
    inp.value = String(toSlider(f, settings[f.key]));
    const val = document.createElement("label");
    val.className = "lgx-val";
    val.title = f.title;
    const txt = document.createElement("input");
    txt.type = "text";
    txt.inputMode = f.decimals ? "decimal" : "numeric";
    txt.className = "lgx-val-in";
    txt.dataset.valKey = f.key;
    txt.value = String(lgxClampField(f, settings[f.key]));
    const unit = document.createElement("span");
    unit.className = "lgx-val-unit";
    unit.textContent = unitOf(f);
    val.append(txt, unit);
    const commit = v => {
      if (party.role === "guest") return;
      if (settings[f.key] !== v) {
        save(f.key, v);
        applyStatic();
      }
      if (optKey && row) showPreview(optKey, row);
    };
    const onSlide = () => {
      const v = fromSlider(f, inp.value);
      txt.value = String(v);
      paintRange(inp);
      commit(v);
    };
    inp.addEventListener("input", onSlide);
    inp.addEventListener("change", onSlide);
    const onType = final => {
      const raw = txt.value.trim().replace(",", ".");
      if (raw === "" || !isFinite(Number(raw))) {
        if (final) txt.value = String(lgxClampField(f, settings[f.key]));
        return;
      }
      const v = lgxClampField(f, raw);
      if (final) txt.value = String(v);
      inp.value = String(toSlider(f, v));
      paintRange(inp);
      commit(v);
    };
    txt.addEventListener("input", () => onType(false));
    txt.addEventListener("change", () => onType(true));
    txt.addEventListener("blur", () => onType(true));
    txt.addEventListener("keydown", e => {
      if (e.key === "Enter") {
        onType(true);
        txt.select();
      }
    });
    txt.addEventListener("focus", () => txt.select());
    box.append(inp, val);
    paintRange(inp);
    return box;
  }
  function paintRange(inp) {
    const pct = (Number(inp.value) - Number(inp.min)) / (Number(inp.max) - Number(inp.min)) * 100;
    inp.style.setProperty("--lgx-pct", pct.toFixed(1) + "%");
  }
  const FIELD_BY_KEY = {};
  for (const f of Object.values(LGX_NUM_FIELDS)) FIELD_BY_KEY[f.key] = f;
  const PV = 200;
  let prev = null, prevTimer = 0, prevScene = null;
  function drawScene() {
    const c = document.createElement("canvas");
    c.width = c.height = PV;
    const g = c.getContext("2d");
    let gr = g.createLinearGradient(0, 0, 0, 120);
    gr.addColorStop(0, "#3f7fd6");
    gr.addColorStop(1, "#f6c17a");
    g.fillStyle = gr;
    g.fillRect(0, 0, PV, 120);
    g.fillStyle = "#ffe9a8";
    g.beginPath();
    g.arc(150, 62, 16, 0, 7);
    g.fill();
    g.fillStyle = "#8a7a9e";
    g.beginPath();
    g.moveTo(0, 112);
    g.quadraticCurveTo(45, 70, 95, 108);
    g.quadraticCurveTo(140, 82, 200, 104);
    g.lineTo(200, 125);
    g.lineTo(0, 125);
    g.fill();
    g.fillStyle = "#33304a";
    [ [ 8, 88, 14 ], [ 24, 96, 10 ], [ 36, 80, 12 ], [ 50, 92, 9 ], [ 160, 86, 12 ], [ 174, 76, 10 ], [ 186, 94, 14 ] ].forEach(([x, y, w]) => g.fillRect(x, y, w, 125 - y));
    gr = g.createLinearGradient(0, 118, 0, PV);
    gr.addColorStop(0, "#9c8a52");
    gr.addColorStop(1, "#5f7d36");
    g.fillStyle = gr;
    g.fillRect(0, 118, PV, 82);
    g.fillStyle = "#3d3d44";
    g.beginPath();
    g.moveTo(92, 118);
    g.lineTo(108, 118);
    g.lineTo(170, PV);
    g.lineTo(30, PV);
    g.fill();
    g.fillStyle = "#f2d24b";
    for (let i = 0; i < 5; i++) {
      const t = i / 5, y = 122 + t * t * 80 + t * 10, h = 3 + t * 9, w = 1.5 + t * 4;
      g.fillRect(100 - w / 2, y, w, h);
    }
    const palm = (x, y, s) => {
      g.strokeStyle = "#5b3b1f";
      g.lineWidth = 3 * s;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + 6 * s, y - 30 * s, x + 2 * s, y - 55 * s);
      g.stroke();
      g.strokeStyle = "#2f7a32";
      g.lineWidth = 4 * s;
      g.lineCap = "round";
      for (const a of [ -2.6, -2, -1.2, -.5, .2 ]) {
        g.beginPath();
        g.moveTo(x + 2 * s, y - 55 * s);
        g.quadraticCurveTo(x + 2 * s + Math.cos(a) * 14 * s, y - 62 * s + Math.sin(a) * 8 * s, x + 2 * s + Math.cos(a) * 24 * s, y - 50 * s + Math.sin(a) * 12 * s + 8 * s);
        g.stroke();
      }
    };
    palm(30, 150, 1);
    palm(176, 160, 1.2);
    palm(140, 128, .6);
    g.fillStyle = "#c0392b";
    g.fillRect(118, 162, 26, 12);
    g.fillStyle = "#1c1c22";
    g.fillRect(121, 172, 6, 5);
    g.fillRect(136, 172, 6, 5);
    g.fillStyle = "#e8eef7";
    g.fillRect(122, 164, 18, 4);
    return c;
  }
  function buildPreview() {
    const p = document.createElement("div");
    p.className = "lgx-prev";
    p.hidden = true;
    p.innerHTML = '<div class="lgx-prev-img"><canvas width="' + PV + '" height="' + PV + '"></canvas>' + '<div class="lgx-prev-compass">W · NW · <b>N</b> · NE · E</div><div class="lgx-prev-black"></div>' + '<div class="lgx-prev-timer"></div></div><div class="lgx-prev-title"></div><div class="lgx-prev-desc"></div>';
    document.body.appendChild(p);
    return p;
  }
  function showPreview(key, anchorRow) {
    const opt = LGX_OPTIONS.find(o => o.key === key);
    if (!opt || !pop || pop.hidden) return;
    if (!prev || !prev.isConnected) prev = buildPreview();
    if (!prevScene) prevScene = drawScene();
    clearInterval(prevTimer);
    const box = prev.querySelector(".lgx-prev-img");
    const cv = box.querySelector("canvas"), g = cv.getContext("2d");
    const black = box.querySelector(".lgx-prev-black"), timer = box.querySelector(".lgx-prev-timer");
    box.className = "lgx-prev-img lgx-pv-" + key;
    cv.style.filter = "";
    timer.textContent = "";
    g.imageSmoothingEnabled = true;
    g.drawImage(prevScene, 0, 0);
    if (key === "blur") cv.style.filter = "blur(" + (lgxBlurPx(eff().blurPercent) / 6).toFixed(1) + "px)";
    if (key === "shuffle") {
      const n = Math.min(10, Math.max(2, Number(eff().shuffleGrid) || 4)), t = PV / n;
      const order = [ ...Array(n * n).keys() ];
      let seed = 7;
      const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [order[i], order[j]] = [ order[j], order[i] ];
      }
      for (let i = 0; i < order.length; i++) if (order[i] === i) {
        const k = (i + 1) % order.length;
        [order[i], order[k]] = [ order[k], order[i] ];
      }
      order.forEach((src, dst) => g.drawImage(prevScene, src % n * t, Math.floor(src / n) * t, t, t, dst % n * t, Math.floor(dst / n) * t, t, t));
      g.strokeStyle = "rgba(0,0,0,0.6)";
      g.lineWidth = 1;
      for (let i = 1; i < n; i++) {
        g.beginPath();
        g.moveTo(i * t, 0);
        g.lineTo(i * t, PV);
        g.moveTo(0, i * t);
        g.lineTo(PV, i * t);
        g.stroke();
      }
    }
    if (key === "tunnel") cv.style.clipPath = "circle(" + lgxClampField(LGX_NUM_FIELDS.tunnel, eff().tunnelSize) + "% at 50% 50%)"; else cv.style.clipPath = "";
    cv.style.animationDuration = key === "rotate" ? (360 / lgxClampField(LGX_NUM_FIELDS.rotate, eff().rotateSpeed)).toFixed(2) + "s" : "";
    if (key === "pixelate") {
      const s = Math.max(2, Math.round(PV / ((Number(eff().pixelSize) || 12) * .6)));
      const tmp = document.createElement("canvas");
      tmp.width = tmp.height = s;
      tmp.getContext("2d").drawImage(prevScene, 0, 0, s, s);
      g.imageSmoothingEnabled = false;
      g.clearRect(0, 0, PV, PV);
      g.drawImage(tmp, 0, 0, PV, PV);
    }
    prev.querySelector(".lgx-prev-title").textContent = opt.label;
    prev.querySelector(".lgx-prev-desc").textContent = opt.title;
    prev.hidden = false;
    const pr = pop.getBoundingClientRect(), rr = anchorRow.getBoundingClientRect();
    const w = prev.offsetWidth, h = prev.offsetHeight;
    let left = pr.right + 10;
    if (left + w > innerWidth - 8) left = pr.left - w - 10;
    const top = Math.min(Math.max(8, rr.top + rr.height / 2 - 110), innerHeight - h - 8);
    prev.style.left = Math.max(8, left) + "px";
    prev.style.top = top + "px";
  }
  function hidePreview() {
    clearInterval(prevTimer);
    if (prev) prev.hidden = true;
  }
  function buildButton(floating) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "lgx-mod-btn" + (floating ? " lgx-floating" : "");
    btn.setAttribute("data-lgx", "button");
    btn.innerHTML = '<span class="lgx-ico">✦</span><span class="lgx-label">Modifiers</span><span class="lgx-badge"></span><span class="lgx-caret"><img alt="" width="14" height="14" src="/home/chevron.svg"></span>';
    btn.addEventListener("click", e => {
      e.preventDefault();
      e.stopPropagation();
      if (pop && !pop.hidden && popAnchor === btn) closePop(); else openPop(btn);
    });
    return btn;
  }
  function openPop(btn) {
    if (!pop || !pop.isConnected) pop = buildPop();
    popAnchor = btn;
    document.querySelectorAll('[data-lgx="button"]').forEach(b => b.classList.toggle("lgx-open", b === btn));
    pop.hidden = false;
    syncPanels();
    placePop();
  }
  function closePop() {
    if (pop) pop.hidden = true;
    document.querySelectorAll('[data-lgx="button"]').forEach(b => b.classList.remove("lgx-open"));
    hidePreview();
  }
  function placePop() {
    if (!pop || pop.hidden || !popAnchor || !popAnchor.isConnected) {
      closePop();
      return;
    }
    const r = popAnchor.getBoundingClientRect();
    const pw = pop.offsetWidth, ph = pop.offsetHeight;
    let left = Math.min(Math.max(8, r.left), innerWidth - pw - 8);
    let top = r.bottom + 8;
    if (top + ph > innerHeight - 8 && r.top - ph - 8 > 8) top = r.top - ph - 8;
    pop.style.left = left + "px";
    pop.style.top = top + "px";
  }
  document.addEventListener("click", e => {
    if (!pop || pop.hidden) return;
    if (pop.contains(e.target) || popAnchor && popAnchor.contains(e.target)) return;
    closePop();
  }, true);
  addEventListener("resize", placePop);
  addEventListener("scroll", placePop, true);
  function syncPanels() {
    const S = eff();
    const guest = party.role === "guest";
    const on = LGX_OPTIONS.filter(o => S[o.key]).length;
    document.querySelectorAll('[data-lgx="button"]').forEach(b => {
      b.classList.toggle("lgx-active", on > 0);
      b.classList.toggle("lgx-locked", guest);
      b.querySelector(".lgx-badge").textContent = on ? String(on) : "";
      b.querySelector(".lgx-ico").textContent = guest ? "🔒" : "✦";
      b.title = guest ? "Modifiers are set by the host" : "Extra difficulty modifiers";
    });
    document.querySelectorAll('[data-lgx="panel"]').forEach(panel => {
      panel.classList.toggle("lgx-locked", guest);
      const reset = panel.querySelector(".lgx-reset");
      if (reset) reset.hidden = guest || on === 0;
      const note = panel.querySelector(".lgx-role");
      if (note) {
        note.textContent = guest ? hostSettings ? "🔒 Set by the host" : "🔒 Waiting for the host (host needs this extension)" : party.role === "host" ? "👑 You're the host: these apply to everyone in the party" : "";
      }
    });
    document.querySelectorAll('[data-lgx="panel"] input[data-num-key]').forEach(inp => {
      inp.disabled = guest;
      const f = FIELD_BY_KEY[inp.dataset.numKey];
      const txt = inp.parentNode.querySelector(".lgx-val-in");
      if (txt) txt.disabled = guest;
      if (!f || document.activeElement === inp || document.activeElement === txt) return;
      inp.value = String(toSlider(f, S[f.key]));
      paintRange(inp);
      if (txt) txt.value = String(lgxClampField(f, S[f.key]));
    });
    document.querySelectorAll('[data-lgx="panel"] input[data-key]').forEach(cb => {
      cb.disabled = guest;
      cb.checked = !!S[cb.dataset.key];
      cb.closest(".lgx-row").classList.toggle("lgx-on", cb.checked);
    });
    document.querySelectorAll('[data-lgx="panel"] [data-sub-of]').forEach(line => {
      line.hidden = !S[line.dataset.subOf];
    });
  }
  function isInGame() {
    return !!getGameCanvas() || /\/guessr\/(singleplayer|game|play)\//.test(location.pathname) || [ ...document.querySelectorAll("header dl dt") ].some(dt => dt.textContent.trim() === "Round");
  }
  function ensurePanel() {
    if (!document.body) return;
    const movement = document.querySelector('[role="radiogroup"][aria-label="Movement"]');
    const fieldset = movement && movement.closest("fieldset");
    if (fieldset && !fieldset.querySelector('[data-lgx="button"]')) {
      fieldset.appendChild(buildButton(false));
      syncPanels();
    }
    const needFloating = !movement && location.pathname.startsWith("/guessr") && !isInGame();
    let fl = document.querySelector('.lgx-mod-btn.lgx-floating');
    if (needFloating && !fl) {
      document.body.appendChild(buildButton(true));
      syncPanels();
    } else if (!needFloating && fl) {
      if (popAnchor === fl) closePop();
      fl.remove();
    }
    if (pop && !pop.hidden && (!popAnchor || !popAnchor.isConnected)) closePop();
  }
  function getGameCanvas() {
    return document.querySelector('main canvas[data-engine^="three"]') || document.querySelector('canvas[data-engine^="three"]');
  }
  function getRoundLabel() {
    const dt = [ ...document.querySelectorAll("header dl dt") ].find(d => d.textContent.trim() === "Round");
    return dt && dt.nextElementSibling ? dt.nextElementSibling.textContent.trim() : null;
  }
  function ensureOverlay(canvas) {
    if (overlay && overlay.isConnected && overlay.previousElementSibling === canvas) return overlay;
    if (overlay) overlay.remove();
    overlay = document.createElement("div");
    overlay.className = "lgx-overlay";
    overlay.innerHTML = '<canvas class="lgx-shuffle"></canvas>' + '<div class="lgx-flash"><span>Viewing time is up - make your guess on the map!</span></div>';
    canvas.after(overlay);
    return overlay;
  }
  function positionOverlay(canvas) {
    if (!overlay) return;
    overlay.style.left = canvas.offsetLeft + "px";
    overlay.style.top = canvas.offsetTop + "px";
    overlay.style.width = canvas.offsetWidth + "px";
    overlay.style.height = canvas.offsetHeight + "px";
  }
  let perm = null;
  let permN = 0;
  function newPerm(n) {
    const total = n * n;
    const p = [ ...Array(total).keys() ];
    for (let tries = 0; tries < 20; tries++) {
      for (let i = total - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [p[i], p[j]] = [ p[j], p[i] ];
      }
      if (p.every((v, i) => v !== i)) break;
    }
    perm = p;
    permN = n;
  }
  let tmp = null;
  function drawFx(src, S, filter, transform) {
    const sc = overlay && overlay.querySelector(".lgx-shuffle");
    if (!sc) return;
    if (!S.shuffle && !S.pixelate) {
      sc.style.display = "none";
      return;
    }
    const w = src.width, h = src.height;
    if (!w || !h) return;
    if (sc.width !== w) sc.width = w;
    if (sc.height !== h) sc.height = h;
    sc.style.display = "block";
    sc.style.filter = filter;
    sc.style.transform = transform;
    const ctx = sc.getContext("2d");
    let img = src;
    if (S.pixelate) {
      const ratio = w / (src.offsetWidth || w);
      const px = Math.max(1, lgxClampField(LGX_NUM_FIELDS.pixelate, S.pixelSize) * ratio);
      const tw = Math.max(1, Math.round(w / px)), th = Math.max(1, Math.round(h / px));
      if (!tmp) tmp = document.createElement("canvas");
      if (tmp.width !== tw) tmp.width = tw;
      if (tmp.height !== th) tmp.height = th;
      const tctx = tmp.getContext("2d");
      tctx.imageSmoothingEnabled = true;
      try {
        tctx.drawImage(src, 0, 0, tw, th);
      } catch (_) {
        return;
      }
      img = tmp;
    }
    ctx.imageSmoothingEnabled = !S.pixelate;
    const iw = img.width, ih = img.height;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, h);
    if (!S.shuffle) {
      try {
        ctx.drawImage(img, 0, 0, iw, ih, 0, 0, w, h);
      } catch (_) {}
      return;
    }
    const n = lgxClampField(LGX_NUM_FIELDS.shuffle, S.shuffleGrid);
    if (!perm || permN !== n) newPerm(n);
    for (let i = 0; i < n * n; i++) {
      const from = perm[i];
      const fx = from % n, fy = Math.floor(from / n);
      const tx = i % n, ty = Math.floor(i / n);
      const sx0 = fx * iw / n, sy0 = fy * ih / n, sw = iw / n, sh = ih / n;
      const dx0 = Math.round(tx * w / n), dy0 = Math.round(ty * h / n);
      const dw = Math.round((tx + 1) * w / n) - dx0, dh = Math.round((ty + 1) * h / n) - dy0;
      try {
        ctx.drawImage(img, sx0, sy0, sw, sh, dx0, dy0, dw, dh);
      } catch (_) {}
    }
    ctx.strokeStyle = "rgba(0,0,0,0.85)";
    ctx.lineWidth = Math.max(2, Math.round(w / 500));
    ctx.beginPath();
    for (let k = 1; k < n; k++) {
      const x = Math.round(k * w / n), y = Math.round(k * h / n);
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();
  }
  function roundNumber() {
    const m = String(currentRound || "").match(/\d+/);
    return m ? Number(m[0]) : 1;
  }
  function hueForRound() {
    return 90 + (roundNumber() * 137 + 41) % 180;
  }
  function onRoundStart(canvas) {
    roundStart = performance.now();
    perm = null;
    ensureOverlay(canvas);
    if (overlay) overlay.classList.remove("lgx-flash-on");
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(tick);
  }
  function tick() {
    const canvas = currentCanvas;
    if (!canvas || !canvas.isConnected) return;
    const t = (performance.now() - roundStart) / 1e3;
    const S = eff();
    const blur = S.blur ? lgxBlurPx(S.blurPercent) : 0;
    const filters = [];
    if (blur > .05) filters.push("blur(" + blur.toFixed(2) + "px)");
    if (S.grayscale) filters.push("grayscale(1)");
    if (S.colorShift) filters.push("hue-rotate(" + hueForRound() + "deg) saturate(1.6)");
    const filter = filters.join(" ") || "none";
    canvas.style.filter = filter;
    const sx = S.mirror ? -1 : 1;
    const sy = S.upsideDown ? -1 : 1;
    const parts = [];
    if (S.rotate) {
      const deg = t * lgxClampField(LGX_NUM_FIELDS.rotate, S.rotateSpeed) % 360;
      const r = deg * Math.PI / 180, c = Math.abs(Math.cos(r)), si = Math.abs(Math.sin(r));
      const cw = canvas.offsetWidth || 1, chh = canvas.offsetHeight || 1;
      const k = Math.max((cw * c + chh * si) / cw, (cw * si + chh * c) / chh);
      parts.push("rotate(" + deg.toFixed(2) + "deg)", "scale(" + k.toFixed(4) + ")");
    }
    if (sx !== 1 || sy !== 1) parts.push("scale(" + sx + ", " + sy + ")");
    const transform = parts.join(" ");
    canvas.style.transform = transform;
    if (overlay) {
      const flashOn = S.flash && t >= lgxClampField(LGX_NUM_FIELDS.flash, S.flashSeconds);
      overlay.classList.toggle("lgx-flash-on", flashOn);
      positionOverlay(canvas);
      drawFx(canvas, S, filter, transform);
    }
    rafId = requestAnimationFrame(tick);
  }
  function applyStatic() {
    const S = eff();
    const root = document.documentElement;
    root.classList.toggle("lgx-t", !!S.tunnel);
    root.style.setProperty("--lgx-tr", lgxClampField(LGX_NUM_FIELDS.tunnel, S.tunnelSize) + "vmin");
    const f0 = [];
    if (S.blur) f0.push("blur(" + lgxBlurPx(S.blurPercent) + "px)");
    if (S.grayscale) f0.push("grayscale(1)");
    if (S.colorShift) f0.push("hue-rotate(180deg) saturate(1.6)");
    root.classList.toggle("lgx-f", f0.length > 0);
    root.style.setProperty("--lgx-f0", f0.join(" ") || "none");
    const tf0 = [];
    if (S.mirror || S.upsideDown) tf0.push("scale(" + (S.mirror ? -1 : 1) + ", " + (S.upsideDown ? -1 : 1) + ")");
    root.classList.toggle("lgx-tf", tf0.length > 0);
    root.style.setProperty("--lgx-tf0", tf0.join(" ") || "none");
    root.classList.toggle("lgx-nc", !!S.noCompass);
    root.classList.toggle("lgx-s", !!(S.shuffle || S.pixelate));
  }
  function loop() {
    updateParty();
    ensurePanel();
    applyStatic();
    const canvas = getGameCanvas();
    const round = getRoundLabel();
    if (canvas && (canvas !== currentCanvas || round !== currentRound)) {
      currentCanvas = canvas;
      currentRound = round;
      onRoundStart(canvas);
    } else if (!canvas && currentCanvas) {
      currentCanvas = null;
      cancelAnimationFrame(rafId);
      if (overlay) {
        overlay.remove();
        overlay = null;
      }
    }
  }
  setInterval(loop, 250);
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      loop();
    });
  }).observe(document.documentElement, {
    childList: true,
    subtree: true
  });
  loop();
})();
