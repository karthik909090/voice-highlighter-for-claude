// Runs on the Claude tab: reads the newest spoken reply, lights up the current word, shows the small panel.
// The text itself is never edited: the highlight is painted with the CSS Custom Highlight API.
(() => {
  "use strict";
  if (globalThis.__voiceHL) globalThis.__voiceHL.stop();
  const VOICE = '[aria-label="Voice reply"]', CLAUDE = '[data-testid="assistant-message"]';
  const SKIP = 'button,[role="toolbar"],[role="status"],svg,script,style,pre,.sr-only,[aria-hidden="true"],[data-testid="TurnStatus"]';
  const BLOCK = /^(P|DIV|LI|UL|OL|H[1-6]|TD|TH|TR|TABLE|BLOCKQUOTE|SECTION|ARTICLE|BR|HR)$/;
  const now = () => Date.now() / 1000;
  const T = new JHCore.Tracker();
  const log = [], t00 = now();
  const note = (s) => { log.push((now() - t00).toFixed(2).padStart(8) + "  " + s); if (log.length > 500) log.shift(); };

  // ---------------------------------------------------------------- reading the page
  let replies = [], words = [], dirty = true, scanAt = 0, startedAt = now(), firstVoice = true, status = "loading", why = "", slow = 0;
  function roots() {
    const icons = [...document.querySelectorAll(VOICE)], out = [];
    for (const i of icons) {
      let r = i.closest("div[dir]");
      if (!r) for (r = i.parentElement; r && r !== document.body && !/\p{L}{2}/u.test(r.textContent); ) r = r.parentElement;
      if (r && r !== document.body && !out.includes(r)) out.push(r);
    }
    if (!icons.length) out.push(...document.querySelectorAll(CLAUDE)); // a chat with no spoken replies marked yet
    return out.slice(-8);
  }
  function wordsOf(root) {
    let bases = [root];
    if (root.matches(CLAUDE)) { const md = [...root.querySelectorAll(".standard-markdown")].filter((x) => !x.parentElement.closest(".standard-markdown")); if (md.length) bases = md; }
    const out = []; let cur = null;
    const end = () => { if (cur) out.push(cur); cur = null; };
    const walk = (el) => {
      for (const n of el.childNodes) {
        if (n.nodeType === 1) {
          if (n.matches(SKIP)) continue;
          const block = BLOCK.test(n.tagName); if (block) end();
          walk(n); if (block) end();
        } else if (n.nodeType === 3) {
          const re = /\S+|\s+/gu, s = n.nodeValue; let m;
          while ((m = re.exec(s))) {
            if (/^\s/.test(m[0])) { end(); continue; }
            if (cur) { cur.text += m[0]; cur.b = n; cur.bo = m.index + m[0].length; }
            else cur = { text: m[0], a: n, ao: m.index, b: n, bo: m.index + m[0].length };
          }
        }
      }
    };
    for (const b of bases) { walk(b); end(); }
    return out;
  }
  const rowOf = (r) => { const e = r.closest("[data-index]"); return e ? +e.dataset.index : NaN; };
  function scan() {
    dirty = false; scanAt = now();
    const found = roots().map((root) => ({ root, row: rowOf(root), w: wordsOf(root) })).filter((r) => r.w.length);
    for (const r of found) r.head = r.w.slice(0, 5).map((x) => x.text).join(" ");
    const same = (a, b) => a.root === b.root || (a.head.startsWith(b.head) || b.head.startsWith(a.head)) && (isNaN(a.row) || isNaN(b.row) || a.row === b.row);
    let fresh = [], at = -1; const taken = new Set();
    found.forEach((f, i) => {
      const k = replies.findIndex((r, j) => !taken.has(j) && same(r, f));
      if (k >= 0) { taken.add(k); at = i; const r = replies[k]; r.root = f.root; if (f.w.length >= r.w.length || f.root === r.root) { r.w = f.w; r.head = f.head; r.row = f.row; } }
    });
    const last = replies[replies.length - 1];
    found.forEach((f, i) => { // only replies below the ones already known are new; older ones scrolled back into view are not
      if (replies.some((r) => r.root === f.root)) return;
      if (!replies.length || i > at && (at >= 0 || isNaN(f.row) || f.row >= last.row)) fresh.push(f);
    });
    if (!replies.length) fresh = fresh.slice(-1).map((f) => ({ ...f, old: true }));
    if (fresh.length) note("reply seen: " + fresh.map((f) => f.w.length + " words, '" + f.head + "'").join(" | "));
    replies.push(...fresh);
    sync();
  }
  function sync() {
    if (replies.length > 5 && !T.speaking && (!T.segs.length || T.ended(now()))) { // forget old replies between turns
      const drop = replies.slice(0, -2).reduce((s, r) => s + r.w.length, 0), shown = T.shown, rate = T.rate;
      replies = replies.slice(-2); T.fullReset(); T.rate = rate; T.shown = Math.max(-1, shown - drop); T.base = T.shown; T.beginAt = 0;
    }
    words = replies.flatMap((r) => r.w.map((w, i) => Object.assign(w, { start: i === 0 })));
    T.setWords(words);
  }
  const mo = new MutationObserver(() => { dirty = true; });
  mo.observe(document.body, { childList: true, subtree: true, characterData: true });

  // ---------------------------------------------------------------- the highlight
  const HL = new Highlight(); HL.priority = 10; CSS.highlights.set("voice-highlighter-word", HL);
  let lit = null;
  function paint(i) {
    const w = i >= 0 ? words[i] : null;
    if (w === lit && (!w || w.a.isConnected)) return;
    if (w && !(w.a.isConnected && w.b.isConnected && w.bo <= w.b.length)) { dirty = true; return; }
    HL.clear(); lit = w;
    if (w) { const r = new Range(); r.setStart(w.a, w.ao); r.setEnd(w.b, w.bo); HL.add(r); }
  }
  let raf = 0, tick = 0;
  function frame() {
    raf = requestAnimationFrame(frame);
    const t = now();
    if (dirty && t - scanAt > 0.06) scan();
    const i = T.at(t);
    paint(i > (T.base ?? -1) && !T.ended(t) ? i : -1);
    if (t - tick > 0.25) { tick = t; panel(); }
  }

  // ---------------------------------------------------------------- from the listener
  const port = chrome.runtime.connect({ name: "voice-highlighter" });
  port.onMessage.addListener((m) => {
    if (m.k === "s") { status = m.state; why = m.why || ""; if (m.state === "ready") startedAt = now(); note("listener " + m.state + (why ? ": " + why : "") + (m.load ? ", uses " + Math.round(m.load * 100) + "% of one core" : "")); return; }
    if (dirty) scan();
    if (m.k === "v") {
      if (firstVoice && m.on) { // nothing was playing when we started: the reply already on screen has been read
        firstVoice = false;
        if (m.t - startedAt > 0.4) { let n = 0; for (const r of replies) { if (!r.old) break; n += r.w.length; } T.shown = n - 1; }
      }
      T.voice(m.on, m.t); note(m.on ? "voice on" : "voice off");
    } else if (m.k === "h") {
      slow = Math.max(m.slow, slow * 0.9);
      T.hear(m.tokens, m.now, m.upto);
      if (m.tokens.length) { const a = T.anchors[T.anchors.length - 1]; note("heard" + m.tokens.map((x) => x.s).join("").toLowerCase() + (a ? "  -> " + (a.i + 1) + "/" + words.length + " '" + words[a.i].text + "'" : "  -> no match") + ", showing " + (T.shown + 1)); }
    }
  });
  port.onDisconnect.addListener(() => stop());

  // ---------------------------------------------------------------- the small panel (kept outside Claude's own page area)
  const host = document.createElement("div"); host.id = "voice-highlighter-panel";
  const sh = host.attachShadow({ mode: "closed" });
  sh.innerHTML = `<style>
    :host{all:initial} .p{position:fixed;left:14px;bottom:14px;z-index:2147483647;width:216px;padding:10px 12px;border-radius:10px;background:#262624;color:#f5f4ef;font:12px/1.45 system-ui,sans-serif;box-shadow:0 4px 18px #0005}
    .r{display:flex;justify-content:space-between;gap:8px}.h{font-weight:600;margin-bottom:4px}.d{color:#b7b5ab}.v{font-variant-numeric:tabular-nums;font-weight:600}
    .t{color:#b7b5ab;white-space:nowrap;overflow:hidden;direction:rtl;text-align:left;margin-top:4px} button{all:unset;cursor:pointer;color:#ffd84d;padding:2px 0} button:focus-visible{outline:2px solid #ffd84d;outline-offset:2px;border-radius:3px}</style>
    <div class="p"><div class="r h"><span id="s"></span><button id="x" aria-label="Hide panel (Alt+Shift+J shows it again)">✕</button></div>
    <div class="r"><span class="d">Highlight lag</span><span class="v" id="l">–</span></div>
    <div class="r"><span class="d">Words matched</span><span class="v" id="m">–</span></div>
    <div class="r"><span class="d">Recogniser delay</span><span class="v" id="d">–</span></div>
    <div class="t" id="t"></div><div class="r" style="margin-top:4px"><button id="c">Copy log</button></div></div>`;
  const $ = (id) => sh.getElementById(id);
  let shown = true;
  chrome.storage.local.get("panel").then((o) => { shown = o.panel !== false; if (shown) document.documentElement.append(host); });
  function toggle(v = !shown) { shown = v; if (v) document.documentElement.append(host); else host.remove(); chrome.storage.local.set({ panel: v }); }
  $("x").onclick = () => toggle(false);
  $("c").onclick = async () => { await navigator.clipboard.writeText("Voice Highlighter for Claude 1.0.0\n" + log.join("\n")); $("c").textContent = "Copied"; setTimeout(() => ($("c").textContent = "Copy log"), 1500); };
  function panel() {
    if (!shown) return;
    const r = T.report(), ms = (x) => (x === null ? "–" : (x > 0 ? "+" : "") + Math.round(x * 1000) + " ms");
    $("s").textContent = status === "loading" ? "Loading…" : status === "error" ? "Problem" : slow > 0.4 ? "Laptop is busy" : T.speaking ? "Following" : "Listening";
    $("l").textContent = ms(r.lag); $("m").textContent = r.match === null ? "–" : Math.round(r.match * 100) + "%"; $("d").textContent = r.delay === null ? "–" : Math.round(r.delay * 1000) + " ms";
    $("t").textContent = status === "error" ? why : r.heard;
  }
  const onMsg = (m) => { if (m && m.cmd === "overlay") toggle(); };
  chrome.runtime.onMessage.addListener(onMsg);
  function stop() {
    cancelAnimationFrame(raf); mo.disconnect(); HL.clear(); CSS.highlights.delete("voice-highlighter-word"); host.remove();
    try { port.disconnect(); chrome.runtime.onMessage.removeListener(onMsg); } catch (e) { /* extension was reloaded */ }
    if (globalThis.__voiceHL === api) delete globalThis.__voiceHL;
  }
  const api = (globalThis.__voiceHL = { stop, T, log });
  scan(); frame();
})();
