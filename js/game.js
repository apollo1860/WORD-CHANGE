/* Wortwandel – Spiellogik */
(() => {
  "use strict";

  // ---------- Hilfen ----------
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  // Großschreibung, die ß behält (JS macht sonst "SS" daraus)
  const up = (s) => s.replace(/ß/g, "\u0000").toUpperCase().replace(/\u0000/g, "ß");
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const store = {
    get(k, d) { try { const v = localStorage.getItem("ww:" + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem("ww:" + k, JSON.stringify(v)); } catch { /* egal */ } },
  };
  const dudenUrl = (w) => "https://www.duden.de/suchen/dudenonline/" + encodeURIComponent(w.toLowerCase());
  const extIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';

  // Zufall mit Startwert (für das Tagesrätsel)
  function mulberry32(a) {
    return () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const hashStr = (s) => { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const todayLabel = () => new Date().toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });

  // ---------- Wörter & Graph ----------
  const VALID = new Set(window.WW_WORDS.valid.split(" "));
  const COMMON = window.WW_WORDS.common.split(" ").filter((w) => VALID.has(w));
  const buckets = new Map();
  for (const w of VALID) {
    const a = [...w];
    for (let i = 0; i < 4; i++) {
      const k = a.slice(0, i).join("") + "_" + a.slice(i + 1).join("");
      let b = buckets.get(k);
      if (!b) buckets.set(k, (b = []));
      b.push(w);
    }
  }
  const nbCache = new Map();
  function neighbors(w) {
    let r = nbCache.get(w);
    if (r) return r;
    const a = [...w], s = new Set();
    for (let i = 0; i < 4; i++) {
      const k = a.slice(0, i).join("") + "_" + a.slice(i + 1).join("");
      for (const x of buckets.get(k) || []) if (x !== w) s.add(x);
    }
    r = [...s].sort();
    nbCache.set(w, r);
    return r;
  }
  function bfs(from) {
    const dist = new Map([[from, 0]]), prev = new Map(), q = [from];
    for (let h = 0; h < q.length; h++) {
      const x = q[h];
      for (const y of neighbors(x)) if (!dist.has(y)) { dist.set(y, dist.get(x) + 1); prev.set(y, x); q.push(y); }
    }
    return { dist, prev };
  }
  function shortestPath(a, z) {
    const { prev, dist } = bfs(z); // rückwärts suchen: erster Schritt ab a liegt direkt in prev
    if (!dist.has(a)) return null;
    const p = [a];
    let x = a;
    while (x !== z) { x = prev.get(x); p.push(x); }
    return p;
  }
  // größte Zusammenhangskomponente
  const MAIN = (() => {
    const seen = new Set();
    let best = new Set();
    for (const w of COMMON) {
      if (seen.has(w)) continue;
      const comp = new Set(bfs(w).dist.keys());
      comp.forEach((x) => seen.add(x));
      if (comp.size > best.size) best = comp;
    }
    return best;
  })();
  const POOL = COMMON.filter((w) => MAIN.has(w));

  const DIFF = {
    easy: { min: 3, max: 3, label: "Leicht" },
    medium: { min: 4, max: 5, label: "Mittel" },
    hard: { min: 6, max: 9, label: "Schwer" },
  };
  // Start/Ziel aus den geläufigsten Wörtern bevorzugen
  const TOP = POOL.slice(0, Math.max(260, Math.floor(POOL.length * 0.6)));
  function makePuzzle(diff, rnd) {
    const { min, max } = DIFF[diff];
    for (let tries = 0; tries < 400; tries++) {
      const start = TOP[Math.floor(rnd() * TOP.length)];
      const { dist } = bfs(start);
      const cands = TOP.filter((w) => { const d = dist.get(w); return d >= min && d <= max; });
      if (!cands.length) continue;
      const target = cands[Math.floor(rnd() * cands.length)];
      return { start, target, par: dist.get(target) };
    }
    return { start: "KALT", target: "WARM", par: 4 };
  }

  // ---------- Zustand ----------
  let settings = { mode: "daily", diff: "medium", sound: true, ...store.get("settings", {}) };
  if (!DIFF[settings.diff]) settings.diff = "medium";
  let G = null; // aktuelles Spiel
  let draft = null, sel = 0, hintLevel = 0, timerId = 0;

  function newGame(opts = {}) {
    const { mode, diff } = settings;
    let puzzle, id;
    if (mode === "daily") {
      id = `daily:${todayKey()}:${diff}`;
      puzzle = makePuzzle(diff, mulberry32(hashStr(id)));
    } else {
      id = `free:${Date.now()}`;
      puzzle = makePuzzle(diff, Math.random);
    }
    const saved = opts.resume || store.get("game", null);
    if (!opts.fresh && saved && saved.id === id) G = saved;
    else if (!opts.fresh && mode === "daily" && store.get("dailyDone", {})[id]) G = store.get("dailyDone", {})[id];
    else if (!opts.fresh && mode === "free" && saved && saved.id.startsWith("free:") && saved.diff === diff && !saved.over) G = saved;
    else G = { id, mode, diff, ...puzzle, path: [puzzle.start], hints: 0, startedAt: Date.now(), elapsed: 0, over: null };
    if (!G.over) G.startedAt = Date.now();
    hintLevel = 0;
    resetDraft();
    sel = firstMismatch();
    renderAll(true);
    startTimer();
    save();
  }
  const current = () => G.path[G.path.length - 1];
  function resetDraft() { draft = [...current()]; }
  function firstMismatch() {
    const c = [...current()], t = [...G.target];
    const i = c.findIndex((ch, k) => ch !== t[k]);
    return i < 0 ? 0 : i;
  }
  function save() {
    if (!G.over) { G.elapsed = elapsed(); G.startedAt = Date.now(); }
    store.set("game", G);
    store.set("settings", settings);
  }

  // ---------- Timer ----------
  const elapsed = () => G.over ? G.elapsed : G.elapsed + (Date.now() - G.startedAt);
  const fmtTime = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  function startTimer() {
    clearInterval(timerId);
    $("#hudTime").textContent = fmtTime(elapsed());
    if (G.over) return;
    timerId = setInterval(() => { $("#hudTime").textContent = fmtTime(elapsed()); }, 500);
  }
  document.addEventListener("visibilitychange", () => {
    if (!G || G.over) return;
    if (document.hidden) save();
    else G.startedAt = Date.now();
  });

  // ---------- Darstellung ----------
  function tileEl(ch, cls = "") {
    const t = document.createElement("div");
    t.className = "tile " + cls;
    t.textContent = ch;
    return t;
  }
  function rowEl(word, { changedIdx = -1, target = G.target } = {}) {
    const r = document.createElement("div");
    r.className = "row";
    const t = [...target];
    [...word].forEach((ch, i) => {
      r.append(tileEl(ch, (i === changedIdx ? "changed " : "") + (ch === t[i] ? "hit" : "")));
    });
    return r;
  }
  const diffIdx = (a, b) => { const x = [...a], y = [...b]; for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return i; return -1; };

  function stepEl(word, idx, ghost = false) {
    const s = document.createElement("div");
    s.className = "step" + (idx === 0 ? " is-start" : "") + (ghost ? " ghost" : "");
    const no = document.createElement("span");
    no.className = "step-no";
    no.textContent = idx === 0 ? "START" : String(idx);
    const prevWord = idx > 0 ? (ghost ? ghost : G.path[idx - 1]) : null;
    const r = rowEl(word, { changedIdx: prevWord ? diffIdx(prevWord, word) : -1 });
    const a = document.createElement("a");
    a.className = "duden";
    a.href = dudenUrl(word);
    a.target = "_blank";
    a.rel = "noopener";
    a.title = `„${word}“ im Duden nachschlagen`;
    a.innerHTML = `<span class="txt">Duden</span>${extIcon}`;
    s.append(no, r, a);
    return s;
  }

  function renderLadder(animateAll) {
    const L = $("#ladder");
    L.innerHTML = "";
    G.path.forEach((w, i) => {
      const s = stepEl(w, i);
      if (!animateAll) s.style.animation = "none";
      else s.style.animationDelay = `${i * 60}ms`;
      L.append(s);
    });
    if (G.over && G.over.solution) {
      G.over.solution.slice(1).forEach((w, k, arr) => {
        const prev = k === 0 ? current() : arr[k - 1];
        const s = stepEl(w, G.path.length + k, prev);
        s.style.animation = "none";
        L.append(s);
      });
    }
    L.scrollTop = L.scrollHeight;
  }
  function addStep(word, ghostPrev) {
    const L = $("#ladder");
    const idx = L.children.length;
    const s = stepEl(word, idx, ghostPrev || false);
    L.append(s);
    requestAnimationFrame(() => { L.scrollTop = L.scrollHeight; });
    return s;
  }

  function renderPlay(flipIdx = -1) {
    const R = $("#playRow");
    const cur = [...current()], t = [...G.target];
    if (R.children.length !== 4) {
      R.innerHTML = "";
      for (let i = 0; i < 4; i++) {
        const el = tileEl("", "");
        el.setAttribute("role", "button");
        el.tabIndex = 0;
        el.dataset.i = i;
        el.addEventListener("click", () => select(i));
        el.addEventListener("keydown", (e) => { if (e.key === " ") { e.preventDefault(); select(i); } });
        R.append(el);
      }
    }
    [...R.children].forEach((el, i) => {
      const ch = draft[i];
      const apply = () => {
        el.textContent = ch;
        el.classList.toggle("changed", ch !== cur[i]);
        el.classList.toggle("hit", ch === t[i]);
      };
      el.classList.toggle("sel", i === sel && !G.over);
      el.setAttribute("aria-label", `Feld ${i + 1}: ${ch}${i === sel ? ", ausgewählt" : ""}`);
      if (i === flipIdx && !reduceMotion) {
        el.classList.remove("flip"); void el.offsetWidth; el.classList.add("flip");
        setTimeout(apply, 170);
      } else apply();
    });
    const tip = $("#playTip");
    if (G.over) tip.textContent = G.over.won ? "Rätsel gelöst" : "Lösung angezeigt";
    else if (draft.join("") !== current()) tip.innerHTML = "<kbd>Enter</kbd> zum Bestätigen";
    else tip.textContent = "Tippe ein Feld an und wähle einen Buchstaben";
    $("#play").style.opacity = G.over ? ".55" : "";
    renderKeyHints();
  }

  function renderGoal(pingIdx = []) {
    const R = $("#goalRow");
    const cur = [...current()];
    if (R.children.length !== 4) { R.innerHTML = ""; for (let i = 0; i < 4; i++) R.append(tileEl("")); }
    [...G.target].forEach((ch, i) => {
      const el = R.children[i];
      el.textContent = ch;
      el.classList.toggle("reached", cur[i] === ch);
      if (pingIdx.includes(i)) { el.classList.remove("ping"); void el.offsetWidth; el.classList.add("ping"); }
    });
    R.setAttribute("aria-label", "Zielwort " + G.target);
  }

  function renderHud() {
    const moves = G.path.length - 1;
    const m = $("#hudMoves");
    if (m.textContent !== String(moves)) { m.textContent = moves; m.classList.remove("bump"); void m.offsetWidth; m.classList.add("bump"); }
    $("#hudPar").textContent = G.par;
    const cur = [...current()], t = [...G.target];
    const n = cur.filter((c, i) => c === t[i]).length;
    $$("#hudPips i").forEach((p, i) => p.classList.toggle("on", i < n));
    $("#btnUndo").disabled = G.path.length < 2 || !!G.over;
    $("#btnHint").disabled = !!G.over;
    $("#btnGiveUp").disabled = !!G.over;
  }

  function renderSetup() {
    $$("#modeSeg button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.mode === settings.mode)));
    $$("#diffSeg button").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.diff === settings.diff)));
    $("#btnNew").title = settings.mode === "daily" ? "Freies Spiel mit neuem Rätsel starten" : "Neues Rätsel";
    requestAnimationFrame(() => { placeThumb($("#modeSeg")); placeThumb($("#diffSeg")); });
  }
  function placeThumb(seg) {
    let th = seg.querySelector(".seg-thumb");
    if (!th) { th = document.createElement("span"); th.className = "seg-thumb"; seg.prepend(th); }
    const on = seg.querySelector('[aria-selected="true"],[aria-checked="true"]');
    if (!on) return;
    th.style.left = on.offsetLeft + "px";
    th.style.width = on.offsetWidth + "px";
  }

  function renderAll(animate) {
    renderSetup();
    renderLadder(animate);
    $("#playRow").innerHTML = "";
    renderPlay();
    renderGoal();
    renderHud();
    $("#board").classList.remove("won");
  }

  // ---------- Tastatur ----------
  const KB = [["Q", "W", "E", "R", "T", "Z", "U", "I", "O", "P", "Ü"], ["A", "S", "D", "F", "G", "H", "J", "K", "L", "Ö", "Ä"], ["ENTER", "Y", "X", "C", "V", "B", "N", "M", "ß", "BACK"]];
  function buildKeyboard() {
    const K = $("#keyboard");
    KB.forEach((row) => {
      const r = document.createElement("div");
      r.className = "kb-row";
      row.forEach((k) => {
        const b = document.createElement("button");
        b.className = "key";
        b.dataset.key = k;
        if (k === "ENTER") { b.className += " wide enter"; b.textContent = "Prüfen"; b.setAttribute("aria-label", "Wort prüfen"); }
        else if (k === "BACK") { b.className += " wide"; b.innerHTML = "⌫"; b.setAttribute("aria-label", "Änderung verwerfen"); }
        else b.textContent = k;
        b.addEventListener("click", () => handleKey(k));
        r.append(b);
      });
      K.append(r);
    });
  }
  function renderKeyHints() {
    const curCh = [...current()][sel];
    $$(".key").forEach((b) => b.classList.toggle("cur", b.dataset.key === curCh));
  }
  function flashKey(k) {
    const b = $(`.key[data-key="${k}"]`);
    if (!b) return;
    b.classList.add("press");
    setTimeout(() => b.classList.remove("press"), 120);
  }

  // ---------- Eingabe ----------
  function select(i) {
    if (G.over) return;
    if (i === sel) return;
    // Nur eine Änderung gleichzeitig: Feldwechsel verwirft die Änderung
    if (draft.join("") !== current()) resetDraft();
    sel = i;
    hintLevel = 0;
    sfx.tick();
    renderPlay();
  }
  function typeLetter(ch) {
    if (G.over) return;
    const cur = [...current()];
    const next = [...cur];
    next[sel] = ch;
    const changedFromDraft = draft[sel] !== ch || draft.join("") !== next.join("");
    draft = next;
    if (changedFromDraft) {
      sfx.flip();
      renderPlay(sel);
      const tile = $("#playRow").children[sel];
      if (tile) burstFrom(tile, ch === [...G.target][sel] ? "mint" : "brass", 10);
    }
  }
  function backspace() {
    if (G.over) return;
    if (draft.join("") !== current()) { draft = [...current()]; sfx.tick(); renderPlay(sel); }
  }
  function submit() {
    if (G.over) return;
    const word = draft.join("");
    const cur = current();
    const row = $("#playRow");
    if (word === cur) return fail("Ändere zuerst einen Buchstaben");
    if (!VALID.has(word)) return fail(`„${word}“ steht nicht in unserem Wörterbuch`);
    if (G.path.includes(word)) return fail(`„${word}“ hattest du schon`);

    const changed = diffIdx(cur, word);
    const before = [...cur], t = [...G.target];
    G.path.push(word);
    hintLevel = 0;
    addStep(word);
    const pings = [...word].map((c, i) => (c === t[i] && before[i] !== t[i] ? i : -1)).filter((i) => i >= 0);
    resetDraft();

    if (word === G.target) return win();

    sfx.ok(pings.length);
    // Treffer am Ziel feiern
    if (pings.length) {
      pings.forEach((i) => burstFrom($("#goalRow").children[i], "mint", 18));
    }
    sel = nextSel(changed);
    renderPlay();
    renderGoal(pings);
    renderHud();
    row.classList.remove("shake");
    $$("#playRow .hint-pulse").forEach((el) => el.classList.remove("hint-pulse"));
    save();
  }
  function nextSel(changed) {
    // Nach einem Zug auf das nächste Feld springen, das noch nicht stimmt
    const c = [...current()], t = [...G.target];
    for (let k = 1; k <= 4; k++) { const i = (changed + k) % 4; if (c[i] !== t[i]) return i; }
    return changed;
  }
  function fail(msg) {
    const row = $("#playRow");
    row.classList.remove("shake"); void row.offsetWidth; row.classList.add("shake");
    setTimeout(() => row.classList.remove("shake"), 500);
    sfx.err();
    toast(msg, "err");
    if (navigator.vibrate) try { navigator.vibrate(60); } catch { /* egal */ }
  }
  function undo() {
    if (G.over || G.path.length < 2) return;
    const L = $("#ladder");
    const last = L.lastElementChild;
    G.path.pop();
    resetDraft();
    hintLevel = 0;
    sfx.undo();
    if (last && !reduceMotion) { last.classList.add("undo-out"); setTimeout(() => last.remove(), 280); }
    else if (last) last.remove();
    renderPlay();
    renderGoal();
    renderHud();
    save();
  }

  function hint() {
    if (G.over) return;
    const p = shortestPath(current(), G.target);
    if (!p || p.length < 2) return;
    const next = p[1];
    const i = diffIdx(current(), next);
    if (hintLevel === 0 || sel !== i) {
      G.hints++;
      hintLevel = 1;
      resetDraft();
      sel = i;
      renderPlay();
      const el = $("#playRow").children[i];
      el.classList.remove("hint-pulse"); void el.offsetWidth; el.classList.add("hint-pulse");
      toast(`Ändere das ${i + 1}. Feld · noch ${p.length - 1} ${p.length - 1 === 1 ? "Zug" : "Züge"} möglich`);
      sfx.hint();
    } else {
      hintLevel = 2;
      G.hints++;
      typeLetter([...next][i]);
      toast(`Versuch es mit „${next}“`);
    }
    save();
  }

  function giveUp() {
    closeModal($("#modalConfirm"));
    const sol = shortestPath(current(), G.target);
    G.elapsed = elapsed();
    G.over = { won: false, solution: sol };
    clearInterval(timerId);
    recordResult(false);
    sfx.giveUp();
    // Lösung Zeile für Zeile einblenden
    sol.slice(1).forEach((w, k) => {
      setTimeout(() => {
        addStep(w, sol[k]);
        sfx.tick();
      }, 260 * (k + 1));
    });
    setTimeout(() => { renderPlay(); renderHud(); showEnd(); }, 260 * sol.length + 400);
    save();
  }

  function win() {
    const moves = G.path.length - 1;
    G.elapsed = elapsed();
    G.over = { won: true, stars: starsFor(moves, G.par) };
    clearInterval(timerId);
    recordResult(true);
    renderPlay();
    renderGoal([0, 1, 2, 3]);
    renderHud();
    sfx.win();
    const row = $("#goalRow");
    [...row.children].forEach((t, i) => t.style.setProperty("--i", i));
    row.classList.add("wave");
    $("#board").classList.add("won");
    const lastRow = $("#ladder").lastElementChild?.querySelector(".row");
    if (lastRow) { [...lastRow.children].forEach((t, i) => t.style.setProperty("--i", i)); lastRow.classList.add("wave"); }
    confetti();
    setTimeout(() => row.classList.remove("wave"), 1200);
    setTimeout(showEnd, reduceMotion ? 200 : 1300);
    save();
  }
  const starsFor = (moves, par) => (moves <= par ? 3 : moves <= par + 2 ? 2 : 1);

  // ---------- Statistik ----------
  function recordResult(won) {
    const st = store.get("stats", { played: 0, won: 0, perfect: 0, streak: 0, best: 0, stars: [0, 0, 0], lastDaily: null });
    st.played++;
    if (won) {
      st.won++;
      const s = G.over.stars;
      st.stars[s - 1]++;
      if (s === 3) st.perfect++;
    }
    if (G.mode === "daily") {
      const day = G.id.split(":")[1];
      if (won) {
        if (st.lastDaily !== day) {
          const y = new Date(); y.setDate(y.getDate() - 1);
          const yKey = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, "0")}-${String(y.getDate()).padStart(2, "0")}`;
          st.streak = st.lastDaily === yKey ? st.streak + 1 : 1;
          st.lastDaily = day;
        }
      } else st.streak = 0;
      st.best = Math.max(st.best, st.streak);
      const done = store.get("dailyDone", {});
      for (const k of Object.keys(done)) if (!k.includes(day)) delete done[k];
      done[G.id] = G;
      store.set("dailyDone", done);
    }
    store.set("stats", st);
  }
  function showStats() {
    const st = store.get("stats", { played: 0, won: 0, perfect: 0, streak: 0, best: 0, stars: [0, 0, 0] });
    const pct = st.played ? Math.round((st.won / st.played) * 100) : 0;
    $("#statGrid").innerHTML = [
      [st.played, "Gespielt"], [pct + "%", "Gelöst"], [st.streak, "Tagesserie"], [st.best, "Beste Serie"],
    ].map(([v, l]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join("");
    const max = Math.max(1, ...st.stars);
    $("#statDist").innerHTML = [3, 2, 1].map((n) => {
      const v = st.stars[n - 1];
      return `<div class="dist-row"><span class="lbl">${"★".repeat(n)}<span style="opacity:.25">${"★".repeat(3 - n)}</span></span><span class="bar"><i style="width:0%">${v}</i></span></div>`;
    }).join("");
    openModal($("#modalStats"));
    requestAnimationFrame(() => requestAnimationFrame(() => {
      $$("#statDist .bar i").forEach((el, k) => { const v = st.stars[2 - k]; el.style.width = Math.max(8, (v / max) * 100) + "%"; });
    }));
  }

  // ---------- Ende ----------
  const starSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.9 6 6.5.8-4.8 4.5 1.2 6.5L12 17.2l-5.8 3.2 1.2-6.5L2.6 9.4l6.5-.8z"/></svg>';
  function showEnd() {
    const won = G.over.won;
    const moves = G.path.length - 1;
    const stars = won ? G.over.stars : 0;
    const S = $("#endStars");
    S.innerHTML = starSvg.repeat(3);
    [...S.children].forEach((s, i) => { if (i < stars) { s.classList.add("on"); s.style.animationDelay = `${150 + i * 180}ms`; } });
    const titles = { 3: "Meisterhaft!", 2: "Stark gemacht!", 1: "Geschafft!" };
    $("#endTitle").textContent = won ? titles[stars] : "Knapp daneben";
    const hints = G.hints ? ` · ${G.hints} ${G.hints === 1 ? "Tipp" : "Tipps"}` : "";
    $("#endSub").innerHTML = won
      ? `${moves} ${moves === 1 ? "Zug" : "Züge"} bei einem Bestweg von ${G.par} · ${fmtTime(G.elapsed)}${hints}`
      : `So wäre es von <strong>${current()}</strong> aus in ${G.over.solution.length - 1} ${G.over.solution.length === 2 ? "Zug" : "Zügen"} gegangen.`;
    const full = won ? G.path : [...G.path, ...G.over.solution.slice(1)];
    const P = $("#endPath");
    P.innerHTML = full.map((w, i) =>
      `${i ? '<span class="arr">→</span>' : ""}<a href="${dudenUrl(w)}" target="_blank" rel="noopener" title="Im Duden nachschlagen" class="${i === 0 ? "first" : i === full.length - 1 ? "last" : ""}" style="animation-delay:${i * 70}ms">${w}</a>`
    ).join("");
    $("#btnAgain").textContent = G.mode === "daily" ? "Weiter im freien Spiel" : "Nächstes Rätsel";
    openModal($("#modalEnd"));
  }
  function shareText() {
    const won = G.over?.won;
    const t = [...G.target];
    const lines = G.path.slice(1).map((w) => [...w].map((c, i) => (c === t[i] ? "🟩" : "⬜")).join(""));
    const head = `Wortwandel ${G.mode === "daily" ? todayLabel() + " " : ""}· ${DIFF[G.diff].label}`;
    const res = won ? `${G.path[0]} → ${G.target} in ${G.path.length - 1} (Bestweg ${G.par}) ${"⭐".repeat(G.over.stars)}` : `${G.path[0]} → ${G.target} – nicht gelöst`;
    return [head, res, ...lines].join("\n");
  }

  // ---------- Dialoge ----------
  let lastFocus = null;
  function openModal(m) {
    lastFocus = document.activeElement;
    m.hidden = false;
    m.classList.remove("closing");
    const f = m.querySelector(".btn.primary") || m.querySelector(".btn, button");
    setTimeout(() => f && f.focus({ preventScroll: true }), 50);
  }
  function closeModal(m) {
    if (m.hidden) return;
    m.classList.add("closing");
    setTimeout(() => { m.hidden = true; m.classList.remove("closing"); lastFocus && lastFocus.focus?.({ preventScroll: true }); }, 190);
  }
  $$(".modal").forEach((m) => {
    m.addEventListener("click", (e) => { if (e.target === m || e.target.closest("[data-close]")) closeModal(m); });
  });
  const openModalEl = () => $$(".modal").find((m) => !m.hidden);

  let toastT = 0;
  function toast(msg, kind = "") {
    const t = $("#toast");
    t.textContent = msg;
    t.className = "toast show " + kind;
    clearTimeout(toastT);
    toastT = setTimeout(() => (t.className = "toast " + kind), 2200);
  }

  function helpExample() {
    const ex = ["KALT", "HALT", "HART", "WART", "WARM"];
    const E = $("#helpExample");
    E.innerHTML = "";
    ex.forEach((w, i) => {
      const r = document.createElement("div");
      r.className = "ex-row";
      r.style.animationDelay = `${150 + i * 220}ms`;
      const a = document.createElement("span");
      a.className = "ex-arrow";
      a.textContent = i === 0 ? "START" : i === ex.length - 1 ? "ZIEL" : `ZUG ${i}`;
      r.append(a, rowEl(w, { changedIdx: i ? diffIdx(ex[i - 1], w) : -1, target: "WARM" }));
      E.append(r);
    });
  }

  // ---------- Klang ----------
  const sfx = (() => {
    let ctx = null;
    const ac = () => {
      if (!settings.sound) return null;
      try { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === "suspended") ctx.resume(); } catch { return null; }
      return ctx;
    };
    function tone(freq, dur = 0.12, type = "sine", vol = 0.12, delay = 0, slide = 0) {
      const c = ac(); if (!c) return;
      const t0 = c.currentTime + delay;
      const o = c.createOscillator(), g = c.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t0);
      if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g).connect(c.destination);
      o.start(t0); o.stop(t0 + dur + 0.02);
    }
    function knock(delay = 0, f = 900) {
      // Holzklacken: kurzes Rauschen durch einen Bandpass
      const c = ac(); if (!c) return;
      const t0 = c.currentTime + delay;
      const buf = c.createBuffer(1, c.sampleRate * 0.05, c.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 4);
      const src = c.createBufferSource(), bp = c.createBiquadFilter(), g = c.createGain();
      src.buffer = buf; bp.type = "bandpass"; bp.frequency.value = f; bp.Q.value = 3; g.gain.value = 0.6;
      src.connect(bp).connect(g).connect(c.destination);
      src.start(t0);
    }
    return {
      tick: () => knock(0, 1400),
      flip: () => { knock(0, 800); tone(520, 0.06, "triangle", 0.05); },
      ok: (hits) => { knock(0, 600); tone(523, 0.12, "triangle", 0.09); tone(784, 0.16, "triangle", 0.08, 0.07); if (hits) tone(1046, 0.22, "sine", 0.08, 0.15); },
      err: () => { tone(180, 0.18, "sawtooth", 0.05, 0, 0.7); tone(140, 0.2, "square", 0.03, 0.05, 0.8); },
      undo: () => tone(440, 0.12, "triangle", 0.07, 0, 0.6),
      hint: () => { tone(880, 0.1, "sine", 0.06); tone(1320, 0.18, "sine", 0.05, 0.08); },
      giveUp: () => { tone(392, 0.2, "triangle", 0.07); tone(330, 0.3, "triangle", 0.07, 0.15); },
      win: () => [523, 659, 784, 1046, 1318].forEach((f, i) => { tone(f, 0.35, "triangle", 0.09, i * 0.09); knock(i * 0.09, 700 + i * 150); }),
    };
  })();

  // ---------- Effekte: Funken & Konfetti ----------
  const fx = $("#fx"), fctx = fx.getContext("2d");
  let parts = [], fxRunning = false, dpr = 1;
  function sizeCanvas(c, ctx) {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = innerWidth * dpr; c.height = innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  function burstFrom(el, kind, n) {
    if (reduceMotion || !el) return;
    const r = el.getBoundingClientRect();
    const col = kind === "mint" ? [css("--mint"), "#c9fbe8"] : [css("--brass"), "#ffe3a8"];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = 1.5 + Math.random() * 3.5;
      parts.push({ x: r.left + r.width / 2, y: r.top + r.height / 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1.5, g: 0.12, life: 1, decay: 0.025 + Math.random() * 0.02, size: 2 + Math.random() * 3, color: col[i % 2], shape: "dot" });
    }
    runFx();
  }
  function confetti() {
    if (reduceMotion) return;
    const cols = [css("--brass"), css("--mint"), css("--paper"), css("--rose"), "#8fb6ff"];
    const letters = "WORTWANDEL";
    for (let i = 0; i < 170; i++) {
      const fromLeft = i % 2 === 0;
      parts.push({
        x: fromLeft ? -10 : innerWidth + 10, y: innerHeight * (0.55 + Math.random() * 0.3),
        vx: (fromLeft ? 1 : -1) * (5 + Math.random() * 9), vy: -(9 + Math.random() * 9),
        g: 0.28, drag: 0.985, life: 1, decay: 0.004 + Math.random() * 0.004,
        size: 6 + Math.random() * 7, color: cols[i % cols.length], rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.35,
        shape: i % 9 === 0 ? "letter" : i % 3 === 0 ? "circle" : "rect", ch: letters[i % letters.length], tilt: Math.random() * 6,
      });
    }
    runFx();
  }
  function runFx() {
    if (fxRunning) return;
    fxRunning = true;
    const step = () => {
      fctx.clearRect(0, 0, innerWidth, innerHeight);
      parts = parts.filter((p) => p.life > 0 && p.y < innerHeight + 40);
      for (const p of parts) {
        p.vy += p.g; if (p.drag) { p.vx *= p.drag; p.vy *= p.drag; }
        p.x += p.vx; p.y += p.vy; p.life -= p.decay;
        fctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.4));
        fctx.fillStyle = p.color;
        if (p.shape === "dot") {
          fctx.beginPath(); fctx.arc(p.x, p.y, Math.max(0, p.size * p.life), 0, Math.PI * 2); fctx.fill();
        } else {
          p.rot += p.vr; p.tilt += 0.1;
          fctx.save(); fctx.translate(p.x, p.y); fctx.rotate(p.rot);
          if (p.shape === "rect") { fctx.scale(1, Math.cos(p.tilt)); fctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); }
          else if (p.shape === "circle") { fctx.beginPath(); fctx.arc(0, 0, p.size / 2.6, 0, Math.PI * 2); fctx.fill(); }
          else { fctx.font = `800 ${p.size * 2.2}px ${css("--f-display")}`; fctx.textAlign = "center"; fctx.textBaseline = "middle"; fctx.fillText(p.ch, 0, 0); }
          fctx.restore();
        }
      }
      fctx.globalAlpha = 1;
      if (parts.length) requestAnimationFrame(step);
      else { fxRunning = false; fctx.clearRect(0, 0, innerWidth, innerHeight); }
    };
    requestAnimationFrame(step);
  }

  // ---------- Hintergrund: treibende Lettern ----------
  const bg = $("#bg"), bctx = bg.getContext("2d");
  let glyphs = [], mouse = { x: 0.5, y: 0.3 };
  function initBg() {
    sizeCanvas(bg, bctx);
    sizeCanvas(fx, fctx);
    const n = Math.round(Math.min(46, (innerWidth * innerHeight) / 26000));
    const pool = "ABCDEFGHIJKLMNOPRSTUVWZÄÖÜß";
    glyphs = Array.from({ length: n }, () => ({
      x: Math.random() * innerWidth, y: Math.random() * innerHeight,
      z: 0.3 + Math.random() * 0.9, ch: pool[Math.floor(Math.random() * pool.length)],
      r: (Math.random() - 0.5) * 0.6, vr: (Math.random() - 0.5) * 0.002, t: Math.random() * 1000,
    }));
  }
  let bgLast = 0;
  function drawBg(ts) {
    const dt = Math.min(50, ts - bgLast || 16); bgLast = ts;
    bctx.clearRect(0, 0, innerWidth, innerHeight);
    const g = bctx.createRadialGradient(innerWidth * mouse.x, innerHeight * mouse.y, 0, innerWidth * mouse.x, innerHeight * mouse.y, Math.max(innerWidth, innerHeight) * 0.7);
    g.addColorStop(0, "rgba(242,184,75,0.07)");
    g.addColorStop(0.45, "rgba(95,224,177,0.035)");
    g.addColorStop(1, "rgba(12,19,32,0)");
    bctx.fillStyle = g; bctx.fillRect(0, 0, innerWidth, innerHeight);
    const font = css("--f-display");
    for (const p of glyphs) {
      p.t += dt * 0.001;
      if (!reduceMotion) { p.y -= p.z * 0.12 * (dt / 16); p.x += Math.sin(p.t * 0.7) * 0.08 * p.z; p.r += p.vr * dt; }
      if (p.y < -80) { p.y = innerHeight + 60; p.x = Math.random() * innerWidth; }
      const px = p.x + (mouse.x - 0.5) * 30 * p.z, py = p.y + (mouse.y - 0.5) * 20 * p.z;
      bctx.save(); bctx.translate(px, py); bctx.rotate(p.r);
      bctx.font = `800 ${28 + p.z * 46}px ${font}`;
      bctx.textAlign = "center"; bctx.textBaseline = "middle";
      bctx.fillStyle = `rgba(232,237,245,${0.025 + p.z * 0.03})`;
      bctx.fillText(p.ch, 0, 0);
      bctx.restore();
    }
    if (!reduceMotion) requestAnimationFrame(drawBg);
  }
  addEventListener("pointermove", (e) => { mouse.x = e.clientX / innerWidth; mouse.y = e.clientY / innerHeight; }, { passive: true });
  let rsT = 0;
  addEventListener("resize", () => { clearTimeout(rsT); rsT = setTimeout(() => { initBg(); placeThumb($("#modeSeg")); placeThumb($("#diffSeg")); if (reduceMotion) drawBg(performance.now()); }, 120); });

  // ---------- Logo: das Wort im Logo wandelt sich selbst ----------
  function logoLoop() {
    const seq = ["WORT", "WART", "HART", "HALT", "HALS", "HAUS", "MAUS", "HAUS", "HALS", "HALT", "HART", "WART"];
    const L = $("#logoCycle");
    L.innerHTML = [...seq[0]].map((c) => `<span>${c}</span>`).join("");
    if (reduceMotion) return;
    let k = 0;
    setInterval(() => {
      const a = seq[k % seq.length], b = seq[(k + 1) % seq.length];
      k++;
      const i = diffIdx(a, b);
      const sp = L.children[i];
      sp.classList.remove("flip"); void sp.offsetWidth; sp.classList.add("flip");
      setTimeout(() => { sp.textContent = [...b][i]; }, 230);
      setTimeout(() => sp.classList.remove("flip"), 520);
    }, 2200);
  }

  // ---------- Ereignisse ----------
  function handleKey(k) {
    if (k === "ENTER") return submit();
    if (k === "BACK") return backspace();
    typeLetter(k);
  }
  document.addEventListener("keydown", (e) => {
    const m = openModalEl();
    if (m) { if (e.key === "Escape") closeModal(m); return; }
    if (e.metaKey || e.altKey) return;
    if (e.ctrlKey) { if (e.key.toLowerCase() === "z") { e.preventDefault(); undo(); } return; }
    const k = e.key;
    if (k === "Enter") { e.preventDefault(); flashKey("ENTER"); submit(); }
    else if (k === "Backspace" || k === "Delete" || k === "Escape") { e.preventDefault(); flashKey("BACK"); backspace(); }
    else if (k === "ArrowLeft") { e.preventDefault(); select((sel + 3) % 4); }
    else if (k === "ArrowRight") { e.preventDefault(); select((sel + 1) % 4); }
    else if (k.length === 1 && /[a-zäöüß]/i.test(k)) {
      const L = k === "ß" ? "ß" : up(k);
      flashKey(L);
      typeLetter(L);
    }
  });

  $("#modeSeg").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b || b.dataset.mode === settings.mode) return;
    settings.mode = b.dataset.mode; sfx.tick(); newGame();
  });
  $("#diffSeg").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b || b.dataset.diff === settings.diff) return;
    settings.diff = b.dataset.diff; sfx.tick(); newGame();
  });
  $("#btnUndo").addEventListener("click", undo);
  $("#btnHint").addEventListener("click", hint);
  $("#btnGiveUp").addEventListener("click", () => openModal($("#modalConfirm")));
  $("#btnConfirmGiveUp").addEventListener("click", giveUp);
  $("#btnNew").addEventListener("click", () => {
    if (settings.mode === "daily") settings.mode = "free";
    newGame({ fresh: true });
    toast(`Neues Rätsel: ${G.start} → ${G.target}`);
  });
  $("#btnAgain").addEventListener("click", () => {
    closeModal($("#modalEnd"));
    settings.mode = "free";
    setTimeout(() => newGame({ fresh: true }), 200);
  });
  $("#btnShare").addEventListener("click", async () => {
    const txt = shareText();
    try { await navigator.clipboard.writeText(txt); toast("Ergebnis kopiert", "ok"); }
    catch {
      const ta = document.createElement("textarea"); ta.value = txt; document.body.append(ta); ta.select();
      try { document.execCommand("copy"); toast("Ergebnis kopiert", "ok"); } catch { toast("Kopieren nicht möglich", "err"); }
      ta.remove();
    }
  });
  $("#btnHelp").addEventListener("click", () => { helpExample(); openModal($("#modalHelp")); });
  $("#btnStats").addEventListener("click", showStats);
  $("#btnResetStats").addEventListener("click", () => { store.set("stats", { played: 0, won: 0, perfect: 0, streak: 0, best: 0, stars: [0, 0, 0], lastDaily: null }); closeModal($("#modalStats")); toast("Statistik zurückgesetzt"); });
  const sndBtn = $("#btnSound");
  sndBtn.setAttribute("aria-pressed", String(settings.sound));
  sndBtn.addEventListener("click", () => {
    settings.sound = !settings.sound;
    sndBtn.setAttribute("aria-pressed", String(settings.sound));
    save();
    if (settings.sound) sfx.ok(1);
    toast(settings.sound ? "Ton an" : "Ton aus");
  });

  // ---------- Start ----------
  buildKeyboard();
  initBg();
  requestAnimationFrame(drawBg);
  logoLoop();
  // Laufendes Spiel bei einer Aktualisierung der Seite übernehmen
  const hot = window.claude?.hot;
  hot?.snapshot?.(() => ({ game: G, settings }));
  const boot = (data) => {
    if (data?.settings) settings = { ...settings, ...data.settings };
    newGame({ resume: data?.game });
    if (G.over) setTimeout(showEnd, 500);
  };
  if (hot?.ready) hot.ready(boot); else boot(hot?.data ?? {});
  if (document.fonts?.ready) document.fonts.ready.then(() => { placeThumb($("#modeSeg")); placeThumb($("#diffSeg")); });
  if (!store.get("seenHelp", false)) {
    store.set("seenHelp", true);
    setTimeout(() => { helpExample(); openModal($("#modalHelp")); }, 600);
  }
  // Für Tests in der Konsole
  window.WW = { get game() { return G; }, VALID, shortestPath, neighbors };
})();
