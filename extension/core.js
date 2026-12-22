// Voice Highlighter for Claude: the matching and timing engine.
// Pure logic: no page, no audio, no network. The page script and the offline tests both run this file.
(() => {
  "use strict";
  const C = {
    TOKEN_BIAS: 0.285,      // the recogniser reports a word this long (s) after it truly began (measured offline)
    LEAD: 0.04,            // extra seconds to run ahead
    INS: 0.45, DEL: 0.6, MIS: -0.7, JUMP: 3.0,
    QN: 0.9, RN: 0.35, RP: 1.2, RW: 7,      // smoothing: glide drift, match jitter, trust in the average rate, words used for the rate
    BLIND: 0.6,                             // the recogniser would have reported any word that began longer ago than this
    HOLD_STRONG: 1.2, HOLD_WEAK: 0.2, // how long to wait at . ? ! and at , ; : for the voice to pause
  };

  // ------------------------------------------------------------------ text -> spoken words
  const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
  const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
  function int(n) { // 0 .. 999,999,999,999 -> words, British "and" included (it is cheap to skip)
    n = Math.floor(n);
    if (n < 20) return [ONES[n]];
    if (n < 100) return [TENS[Math.floor(n / 10)], ...(n % 10 ? [ONES[n % 10]] : [])];
    if (n < 1000) return [ONES[Math.floor(n / 100)], "hundred", ...(n % 100 ? ["and", ...int(n % 100)] : [])];
    for (const [v, w] of [[1e9, "billion"], [1e6, "million"], [1e3, "thousand"]])
      if (n >= v) { const r = n % v; return [...int(n / v), w, ...(r ? [...(r < 100 ? ["and"] : []), ...int(r)] : [])]; }
    return [];
  }
  const ORD = { one: "first", two: "second", three: "third", five: "fifth", eight: "eighth", nine: "ninth", twelve: "twelfth" };
  function ordinal(n) { const w = int(n), l = w.pop(); w.push(ORD[l] || (l.endsWith("y") ? l.slice(0, -1) + "ieth" : l + "th")); return w; }
  const digits = (s) => [...s].filter((c) => /\d/.test(c)).map((c) => ONES[+c]);
  function year(n) {
    const a = Math.floor(n / 100), b = n % 100;
    if (n >= 2000 && n < 2010) return int(n);
    return b === 0 ? [...int(a), "hundred"] : [...int(a), ...(b < 10 ? ["oh"] : []), ...int(b)];
  }
  const UNIT = { "%": "percent", km: "kilometres", kg: "kilograms", cm: "centimetres", mm: "millimetres", ms: "milliseconds", gb: "gigabytes", mb: "megabytes", kb: "kilobytes", tb: "terabytes", ghz: "gigahertz", hz: "hertz", x: "times", k: "thousand", m: "million", bn: "billion", am: "a m", pm: "p m", "°c": "degrees celsius", "°f": "degrees fahrenheit", "°": "degrees", h: "hours", s: "s", st: "", nd: "", rd: "", th: "" };
  const MONEY = { "£": ["pounds", "pence"], "$": ["dollars", "cents"], "€": ["euros", "cents"], "₹": ["rupees", "paise"] };
  const ABBR = { "dr": ["doctor"], "mr": ["mister"], "mrs": ["missus"], "ms": ["miz"], "prof": ["professor"], "st": ["saint"], "vs": ["versus"], "etc": ["et", "cetera"], "e.g": ["for", "example"], "i.e": ["that", "is"], "approx": ["approximately"], "no": ["no"] };
  const SYM = { "&": "and", "+": "plus", "=": "equals", "@": "at", "→": "to", "×": "times", "~": "about", "≈": "about", "<": "less than", ">": "greater than" };

  // One number like 1,200 / 1.35 / 2026 -> every way it is likely to be said
  function number(s) {
    const t = s.replace(/,/g, "");
    if (/^\d+\.\d+$/.test(t)) { const [a, b] = t.split("."); return [[...int(+a), "point", ...digits(b)]]; }
    if (/^\d+(\.\d+){2,}$/.test(t)) return [t.split(".").flatMap((p, i) => (i ? ["point", ...int(+p)] : int(+p)))];
    if (!/^\d+$/.test(t)) return [[]];
    if (t.length > 1 && t[0] === "0" || t.length > 12) return [digits(t)];
    const out = [int(+t)];
    if (t.length === 4 && !s.includes(",") && +t >= 1100) out.push(year(+t));
    if (t.length >= 3 && t.length !== 4 && !s.includes(",")) out.push(digits(t));
    return out;
  }
  function piece(p) { // no spaces, no hyphens inside
    let m;
    if ((m = p.match(/^([£$€₹])([\d,]+)(?:\.(\d+))?(k|m|bn)?$/i))) {
      const [maj, min] = MONEY[m[1]], a = int(+m[2].replace(/,/g, ""));
      if (m[4]) return [[...a, ...(m[3] ? ["point", ...digits(m[3])] : []), UNIT[m[4].toLowerCase()], maj]];
      if (m[3] && m[3].length === 2) return +m[3] ? [[...a, maj, "and", ...int(+m[3]), min], [...a, "point", ...digits(m[3]), maj]] : [[...a, maj]];
      return [[...a, ...(m[3] ? ["point", ...digits(m[3])] : []), maj]];
    }
    if ((m = p.match(/^(\d{1,2}):(\d{2})(am|pm)?$/i)))
      return [[...int(+m[1]), ...(+m[2] ? [...(+m[2] < 10 ? ["oh"] : []), ...int(+m[2])] : []), ...(m[3] ? [m[3][0].toLowerCase(), "m"] : [])]];
    if ((m = p.match(/^(\d+)(st|nd|rd|th)$/i))) return [ordinal(+m[1])];
    if ((m = p.match(/^(\d[\d,.]*\d|\d)([a-z%°]+)?$/i))) {
      const u = m[2] ? (UNIT[m[2].toLowerCase()] ?? m[2].toLowerCase()).split(" ").filter(Boolean) : [];
      return number(m[1]).map((n) => [...n, ...u]);
    }
    if ((m = p.match(/^([a-z]+)([\d.]+)$/i))) return number(m[2]).map((n) => [...plain(m[1]), ...n]);
    return [plain(p)];
  }
  function plain(p) {
    const bare = p.replace(/\.$/, "").toLowerCase();
    if (ABBR[bare]) return ABBR[bare];
    if (/^([a-z]\.)+[a-z]?\.?$/i.test(p)) return p.replace(/\./g, "").toLowerCase().split("");
    if (/^[A-Z]{2,5}s?$/.test(p) && (p.length <= 3 || !/[AEIOUY]/.test(p))) { const c = p.replace(/s$/, "").toLowerCase().split(""); return c; }
    return p.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^\p{L}\p{N}']+/u).filter((x) => /[\p{L}\p{N}]/u.test(x));
  }
  function spoken(tok) { // -> list of alternatives, each a list of words
    let t = tok.replace(/[‘’ʼ]/g, "'").replace(/[“”"*_`()[\]{}«»]/g, "").replace(/^'+|'+$/g, "");
    if (SYM[t]) return [SYM[t].split(" ")];
    t = t.replace(/[,;:!?…]+$/, "").replace(/\.+$/, (d) => (/^(dr|mr|mrs|ms|prof|st|vs|etc|([a-z]\.)+[a-z])$/i.test(t.replace(/\.+$/, "")) ? d : ""));
    let alts = [[]];
    for (const p of t.split(/[-–—\/]+/).filter(Boolean)) {
      const a = piece(p); alts = alts.flatMap((x) => a.map((y) => [...x, ...y])).slice(0, 4);
    }
    return alts.map((a) => a.flatMap((w) => String(w).split(" ")).filter(Boolean));
  }
  function endKind(tok) { // 2 = sentence end, 1 = comma-like, 0 = none
    const t = tok.replace(/[”’"'»)\]*_]+$/u, "");
    if (/[.!?…]$/.test(t)) return /^(dr|mr|mrs|ms|prof|st|vs|e\.g|i\.e)\.$/i.test(t.replace(/^[^\p{L}]+/u, "")) ? 0 : 2;
    return /[,;:—–]$/.test(t) ? 1 : 0;
  }

  // ------------------------------------------------------------------ lengths and likeness
  const LIGHT = new Set("a an the of to in on at is it and or as for be by i he she we you my his her its our was are were that this but if so do with from not has had have can will just".split(" "));
  function syll(w) {
    if (w.length === 1) return w === "w" ? 3 : w === "a" || w === "i" ? 0.6 : 1.2;
    const s = w.replace(/'/g, "").replace(/(?:[^laeiouy]es|[^aeiouytd]ed|[^l]e)$/, (x) => x[0]).replace(/^y/, "");
    return Math.max(1, (s.match(/[aeiouy]{1,2}/g) || []).length);
  }
  const weight = (w) => (LIGHT.has(w) ? 0.68 : 0.32 + 0.24 * syll(w) + 0.15 * Math.min(12, w.length));
  function dist(a, b) {
    const d = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let p = d[0]; d[0] = i;
      for (let j = 1; j <= b.length; j++) { const q = d[j]; d[j] = Math.min(q + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = q; }
    }
    return d[b.length];
  }
  const norm = (w) => w.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
  const SAME = { gray: "grey", ok: "okay", mum: "mom" };
  const key = (w) => w.replace(/^(wr|wh)/, (x) => (x === "wr" ? "r" : "w")).replace(/ph/g, "f").replace(/gh/g, "").replace(/ck|q|c(?![eiy])/g, "k").replace(/c/g, "s").replace(/x/g, "ks").replace(/z/g, "s").replace(/(.)\1+/g, "$1").replace(/[aeiouy]+/g, "a").replace(/a$/, "");
  const memo = new Map();
  function sim(h, r) { // 1 = same word ... C.MIS = different
    if (h === r) return LIGHT.has(r) || r.length < 3 ? 0.6 : 1;
    const k = h + "|" + r; let v = memo.get(k);
    if (v !== undefined) return v;
    if ((SAME[h] || h) === (SAME[r] || r)) v = 1;
    else {
      const n = Math.max(h.length, r.length), a = 1 - dist(h, r) / n;
      const kh = key(h), kr = key(r), b = kh.length > 1 && kr.length > 1 ? 0.92 * (1 - dist(kh, kr) / Math.max(kh.length, kr.length)) : 0;
      const s = Math.max(a, b);
      v = n >= 3 && s >= 0.5 ? (s - 0.35) * 1.3 : C.MIS;
      if (v > 0 && Math.min(h.length, r.length) < 3) v = Math.min(v, 0.3);
    }
    if (memo.size > 60000) memo.clear();
    memo.set(k, v); return v;
  }

  // ------------------------------------------------------------------ the tracker
  class Tracker {
    constructor(opts = {}) { this.opt = { ...C, ...opts }; this.rate = opts.rate || 5.2; this.fullReset(); }
    fullReset() {
      this.words = []; this.nodes = []; this.total = 0; this.hyp = []; this.cols = []; this.anchors = [];
      this.segs = []; this.speaking = false; this.shown = -1; this.shownAt = 0; this.floor = 0;
      this.pauseSnaps = []; this.stats = { lags: [], hits: [], delays: [] }; this.starts = new Map(); this.switches = new Map(); this.pending = [];
      this.lastOnset = 0; this.behind = 0;
    }

    // words: [{text, start?}] ; start=true marks the first word of a reply
    setWords(list) {
      let same = 0;
      while (same < list.length && same < this.words.length && list[same].text === this.words[same].text && !!list[same].start === !!this.words[same].start) same++;
      if (same === list.length && same === this.words.length) return false;
      const keepNodes = same < this.words.length ? this.words[same].n0 : this.nodes.length;
      this.words.length = same; this.nodes.length = keepNodes;
      let pos = same ? this.words[same - 1].p1 : 0;
      for (let i = same; i < list.length; i++) {
        const alts = spoken(list[i].text), w = { text: list[i].text, start: !!list[i].start, end: endKind(list[i].text), n0: this.nodes.length, p0: pos };
        let len = Math.max(0, ...alts.map((a) => a.reduce((s, x) => s + weight(x), 0)));
        if (len) len += w.end === 1 ? 0.45 : w.end === 2 ? 0.2 : 0;   // words are drawn out before a pause
        const exits = i ? this.words[i - 1].exits : [];
        w.exits = [];
        for (const a of alts) {
          const tot = a.reduce((s, x) => s + weight(x), 0) || 1; let q = 0;
          a.forEach((x, k) => {
            const id = this.nodes.length, f = weight(x) / tot * len;
            this.nodes.push({ w: norm(x), i, prev: k ? [id - 1] : exits, p: pos + q, len: f, first: k === 0 });
            q += f;
            if (k === a.length - 1) w.exits.push(id);
          });
          if (!a.length) w.exits.push(...exits);
        }
        w.exits = [...new Set(w.exits)];
        pos += len; w.p1 = pos; this.words.push(w);
      }
      this.total = pos;
      this.anchors = this.anchors.filter((a) => a.i < same);
      // a new reply's text turned up just after its voice began
      const L = this.hyp[this.hyp.length - 1];
      if (this.speaking && this.turnAt > this.beginAt && L && L.t < this.turnAt - 0.2 && list.slice(same).some((w) => w.start)) { const at = this.turnAt; this.begin(at); }
      // redo recent matching against the new text
      if (this.hyp.length) this.recompute(Math.max(0, this.hyp.length - 14), keepNodes);
      return true;
    }

    blank(prior) { return { s: new Float32Array(this.nodes.length).fill(-1e6), h: new Int32Array(this.nodes.length).fill(-1), m: new Int32Array(this.nodes.length).fill(-1), r: new Float32Array(this.nodes.length), prior }; }

    // Where could speech begin? At the current place, or at the start of any newer reply; anywhere else costs more.
    begin(t) {
      const a = this.anchors[this.anchors.length - 1];
      this.base = a ? a.i : Math.max(-1, this.shown);
      this.hyp = []; this.cols = []; this.anchors = [];
      this.beginAt = t;
    }
    startCost(nodeIdx) {
      const nd = this.nodes[nodeIdx], w = this.words[nd.i];
      if (nd.first && w.start && nd.i > this.base) return 0;
      if (this.base >= 0 && nd.i > this.base && nd.i <= this.base + 2) return 0;
      if (nd.i <= this.base) return 5;
      return this.base >= 0 && nd.i < this.base + 12 ? 1.2 : 1.8;
    }

    step(j) { // match recognised word j against every place in the text
      const N = this.nodes.length, h = this.hyp[j].w, prev = j ? this.cols[j - 1] : null, prev2 = j > 1 ? this.cols[j - 2] : null;
      const out = this.blank(), O = this.opt, hh = j ? norm(this.hyp[j - 1].w + h) : "", last = this.hyp[j].open;
      let far = -1e6, farIdx = -1;               // best earlier place, for a jump
      for (let i = 0; i < N; i++) {
        const nd = this.nodes[i], P = nd.prev;
        let sm = sim(h, nd.w);
        if (last && sm < 0.5 && h.length >= 2 && nd.w.length > h.length && nd.w.startsWith(h)) sm = 0.5;
        let b = -1e6, bh = -1, bm = -1, br = 0;
        const take = (v, hi, mi, r) => { if (v > b) { b = v; bh = hi; bm = mi; br = r; } };
        // start here
        const sc = -this.startCost(i) - O.INS * j * 0.6;
        if (sm > 0) take(sc + sm, j, i, sm); else take(sc + sm, -1, -1, 0);
        if (prev) {
          for (const p of P) if (p < prev.s.length) {
            if (sm > 0) take(prev.s[p] + sm, j, i, prev.r[p] * 0.75 + sm); else take(prev.s[p] + sm, prev.h[p], prev.m[p], prev.r[p] * 0.6);
          }
          if (farIdx >= 0 && sm > 0) take(far - (nd.first && this.words[nd.i].start ? 1 : O.JUMP) + sm, j, i, sm);
          if (i < prev.s.length) take(prev.s[i] - O.INS, prev.h[i], prev.m[i], prev.r[i] * 0.8); // extra heard word
          // two heard words = one written word ("to morrow", "per cent")
          if (prev2 || j === 1) {
            const s2 = sim(hh, nd.w);
            if (s2 > 0.75) { if (prev2) for (const p of P) if (p < prev2.s.length) take(prev2.s[p] + 1.2 * s2, j - 1, i, prev2.r[p] * 0.75 + s2); if (j === 1) take(-this.startCost(i) + 1.2 * s2, 0, i, s2); }
          }
          // one heard word = two written words
          for (const p of P) for (const q of this.nodes[p].prev) if (q < prev.s.length && h.length > 5) {
            const s3 = sim(h, this.nodes[p].w + nd.w); if (s3 > 0.6) take(prev.s[q] + 1.2 * s3, j, p, prev.r[q] * 0.75 + s3);
          }
          if (i < prev.s.length && prev.s[i] > far) { far = prev.s[i]; farIdx = i; }
        }
        // skip a written word
        for (const p of P) take(out.s[p] - O.DEL, out.h[p], out.m[p], out.r[p] * 0.85);
        out.s[i] = b; out.h[i] = bh; out.m[i] = bm; out.r[i] = br;
      }
      this.cols[j] = out;
    }
    recompute(from) {
      // columns before `from` were built on older text: pad them
      const N = this.nodes.length;
      for (let j = Math.max(0, from - 2); j < from; j++) {
        const c = this.cols[j]; if (!c) continue;
        if (c.s.length !== N) { const n = this.blank(), k = Math.min(N, c.s.length); n.s.set(c.s.subarray(0, k)); n.h.set(c.h.subarray(0, k)); n.m.set(c.m.subarray(0, k)); n.r.set(c.r.subarray(0, k)); this.cols[j] = n; }
      }
      for (let j = from; j < this.hyp.length; j++) { this.step(j); this.read(j); }
      this.fit();
    }

    // tokens: [{t, s}] with t in clock seconds; s starts with a space at each new word. now = when they were reported
    hear(tokens, now, upto) {
      if (upto !== undefined) this.upto = upto;
      if (!tokens.length) return;
      if (!this.nodes.length) { this.queue = (this.queue || []).concat(tokens).slice(-60); return; }
      if (this.queue) { tokens = this.queue.concat(tokens); this.queue = null; }
      let first = this.hyp.length;
      for (const k of tokens) {
        const s = k.s, open = !(s.startsWith(" ") || s.startsWith("▁")) && this.hyp.length;
        const L = this.hyp[this.hyp.length - 1];
        if (open && k.t - L.last < 0.9) { L.raw += s; L.last = k.t; first = Math.min(first, this.hyp.length - 1); }
        else { if (L) L.open = false; this.hyp.push({ raw: s.replace(/^[ ▁]/, ""), t: k.t - this.opt.TOKEN_BIAS, last: k.t, open: true, now }); first = Math.min(first, Math.max(0, this.hyp.length - 2)); }
      }
      for (const h of this.hyp.slice(first)) h.w = norm(h.raw);
      if (!this.nodes.length) return;
      this.recompute(first);
      for (const c of this.cols.slice(0, Math.max(0, this.cols.length - 18))) if (c && c.s.length) { c.s = c.r = new Float32Array(0); c.h = c.m = new Int32Array(0); }
    }
    read(j) { // best place after word j -> an anchor (time, place)
      const c = this.cols[j]; let b = -1, v = -1e6;
      for (let i = 0; i < c.s.length; i++) if (c.s[i] > v) { v = c.s[i]; b = i; }
      this.anchors = this.anchors.filter((a) => a.j < j);
      const hw = this.hyp[j]; hw.hit = false;
      if (b < 0 || c.h[b] < 0 || c.m[b] < 0 || c.h[b] !== j && c.h[b] !== j - 1) return;
      const m = c.m[b], nd = this.nodes[m], src = this.hyp[c.h[b]], conf = c.r[b];
      const guess = this.locate(src.t), off = Math.abs(nd.p - guess) / this.rate;
      const need = off < 0.7 ? 0.55 : off < 1.6 ? 1.0 : nd.first && this.words[nd.i].start && nd.i > this.base ? 0.9 : 1.7;
      if (conf < need) return;
      hw.hit = c.h[b] === j;
      const fin = this.words[nd.i].exits.includes(m);
      this.anchors.push({ j, h: c.h[b], fin, q: fin ? this.words[nd.i].p1 : nd.p + nd.len, t: src.t, p: nd.p, i: nd.i, conf, first: nd.first, now: hw.now });
      if (this.anchors.length > 40) this.anchors.shift();
    }

    // ---- voice on / off, as heard. t = when it changed
    voice(on, t) {
      if (on === this.speaking) return;
      this.speaking = on;
      if (on) {
        const gap = this.segs.length ? t - this.segs[this.segs.length - 1].b : 99;
        if (gap > 0.8) this.turnAt = t;
        if (gap > 2.5 || !this.beginAt || gap > 0.8 && this.newer()) this.begin(t);
        this.segs.push({ a: t, b: Infinity, gap }); if (this.segs.length > 60) this.segs.shift();
        this.resume = this.stoppedAt !== undefined ? { t, p: this.stoppedAt } : null;
      } else if (this.segs.length) this.segs[this.segs.length - 1].b = t;
      this.fit();
    }
    newer() { // is there a later reply than the one being read?
      const a = this.anchors[this.anchors.length - 1];
      for (let i = this.words.length - 1, e = a ? a.i : this.shown; i > e; i--) if (this.words[i].start) return true;
      return false;
    }
    voiced(t0, t1) { // seconds of actual speech between two times
      if (t1 < t0) return -this.voiced(t1, t0);
      let s = 0; for (let k = this.segs.length - 1; k >= 0; k--) { const g = this.segs[k]; if (g.b <= t0) break; s += Math.max(0, Math.min(t1, g.b) - Math.max(t0, g.a)); }
      return s;
    }

    // ---- turn anchors and pauses into one smooth position line
    fit() {
      const A = this.anchors.slice(-14), base = this.beginAt || 0;
      let p, t, r = this.rate, V = 1.2, ev;
      ev = A.map((a) => ({ t: a.t, p: a.p, v: this.opt.RN + (a.first ? 0 : 0.3) }));
      const from = A.length ? A[0].t : base;
      if (!A.length) {
        // nothing recognised yet: assume the next unread word, or the start of the newest reply
        p = this.guessStart(); t = base; V = 4;
      } else { p = A[0].p; t = A[0].t; }
      // pauses since `from`: each end of speech should sit on a punctuation mark, each restart on the next word
      const segs = this.segs.filter((g) => g.b >= from || g.b === Infinity);
      const marks = [];
      for (const g of segs) { if (g.a > from) marks.push({ t: g.a, on: true, gap: g.gap }); if (g.b !== Infinity && g.b > from) marks.push({ t: g.b, on: false, g }); }
      const all = [...ev.map((e) => ({ ...e, k: 0 })), ...marks.map((m) => ({ ...m, k: 1 }))].sort((a, b) => a.t - b.t);
      let snapped = null;
      const upd = (z, R) => { const K = V / (V + R); p += K * (z - p); V *= 1 - K; };
      let lastA = null; const rs = [];
      for (const e of all) {
        const dv = this.voiced(t, e.t);
        p = this.glide(p, dv, r); V += this.opt.QN * Math.abs(dv) + 0.02; t = Math.max(t, e.t);
        if (e.k === 0) {
          if (lastA) { const d = this.voiced(lastA.t, e.t); if (d > 0.35 && e.p > lastA.p) { rs.push([(e.p - lastA.p), d]); lastA = e; } } else lastA = e;
          upd(e.p, e.v); if (Math.abs(e.p - p) > 5) { p = e.p; V = 1; }
        } else if (!e.on) { snapped = this.beforePause(e.t, e.g); if (snapped === null) snapped = this.boundaryNear(p, V); if (snapped !== null) { p = snapped - 0.01; V = Math.min(V, 0.8); } }
        else if (snapped !== null) { if (e.gap > 0.09) { p = snapped; V = 0.3; } snapped = null; }
      }
      // measured speaking rate (weighted syllables per voiced second), eased towards the running average
      if (rs.length) {
        const n = rs.slice(-this.opt.RW); let P = this.rate * this.opt.RP, D = this.opt.RP;
        for (const [a, b] of n) { const x = a / b; if (x > 0.8 && x < 16) { P += a; D += b; } }
        r = P / D;
        if (this.anchors.length && this.anchors[this.anchors.length - 1].j !== this.rateJ) { this.rateJ = this.anchors[this.anchors.length - 1].j; this.rate += 0.06 * (r - this.rate); }
      }
      this.line = { t, p, r };
    }
    guessStart() {
      let k = -1; for (let i = this.words.length - 1; i > this.base; i--) if (this.words[i].start) { k = i; break; }
      if (k >= 0) { let j = k; for (let i = this.base + 1; i < k; i++) if (this.words[i].start) { j = i; break; } return this.words[j].p0; }
      const w = this.words[Math.min(this.words.length - 1, this.base + 1)]; return w ? w.p0 : 0;
    }
    beforePause(t, g) { // once the recogniser has listened past a pause, it knows which word came last before it
      if (this.upto === undefined || this.upto - this.opt.BLIND < t) return null;
      let h = -1; for (let j = this.hyp.length - 1; j >= 0; j--) if (this.hyp[j].t < t - 0.03) { h = j; break; }
      const a = this.anchors.find((x) => x.h === h); if (!a) return null;
      const k = this.segs.indexOf(g), gap = k + 1 < this.segs.length ? this.segs[k + 1].a - t : 1;
      return gap < 0.25 && !(a.fin && this.words[a.i].end) ? null : a.q;
    }
    boundaryNear(p, V) { // nearest punctuation, as the place where the next word starts
      const reach = Math.min(5, 1.8 + 1.2 * Math.sqrt(V)); let best = null, bd = reach;
      for (let i = this.wordAt(p, true) - 6, e = i + 14; i < e; i++) {
        const w = this.words[i]; if (!w || !w.end) continue;
        const d = Math.abs(w.p1 - p) - (w.end === 2 ? 0.6 : 0);
        if (d < bd) { bd = d; best = w.p1; }
      }
      return best;
    }
    glide(p, dv, r) { // move on by dv voiced seconds, but wait at punctuation for the pause that belongs there
      let q = p + dv * r;
      if (dv <= 0) return q;
      for (let i = Math.max(0, this.wordAt(p, true)); i < this.words.length && this.words[i].p1 <= q + 1e-6; i++) {
        const w = this.words[i]; if (!w.end || w.p1 <= p + 1e-6) continue;
        const hold = (w.end === 2 ? this.opt.HOLD_STRONG : this.opt.HOLD_WEAK) * r;
        q = Math.max(w.p1 - 0.01, q - hold); if (q <= w.p1) return Math.min(q, w.p1 - 0.01);
      }
      return q;
    }
    locate(t) {
      if (!this.line) return 0;
      const p = this.glide(this.line.p, this.voiced(this.line.t, t), this.line.r);
      const a = this.anchors[this.anchors.length - 1], h = this.hyp[this.hyp.length - 1];
      if (this.upto === undefined) return p;
      if (!h) { if (this.upto - this.opt.BLIND > this.beginAt + 0.25) return Math.min(p, this.guessStart()); const c = Math.max(this.beginAt, this.upto - this.opt.BLIND); return Math.min(p, this.guessStart() + this.voiced(c, t) * this.line.r); }
      if (!a) return p;
      // nothing new was heard up to `clear`, so the next word cannot have begun before then
      const clear = this.upto - this.opt.BLIND; if (clear <= a.t || h.t > a.t + 0.05) return p;
      const g = this.segs[this.segs.length - 1], resumed = g && g.a > a.t + 0.05 && g.a <= t && g.a > clear - 0.1;
      return Math.min(p, this.glide(resumed ? a.q : a.q - 0.01, Math.max(0, this.voiced(clear, t)), this.line.r));
    }
    wordAt(p) {
      let a = 0, b = this.words.length - 1; if (b < 0) return -1;
      while (a < b) { const m = (a + b + 1) >> 1; if (this.words[m].p0 <= p + 1e-3) a = m; else b = m - 1; }
      while (a > 0 && this.words[a].p1 === this.words[a].p0) a--;   // a word that is not spoken, such as a dash
      return a;
    }

    // the word to light up at clock time t (-1 = none)
    at(t) {
      if (!this.line || !this.words.length || !this.segs.length) return -1;
      const quiet = this.speaking ? 0 : t - this.segs[this.segs.length - 1].b;
      let i = this.speaking || quiet < 0.02 ? this.wordAt(this.locate(t + this.opt.LEAD)) : this.wordAt(this.locate(t));
      const last = this.anchors[this.anchors.length - 1];
      if (i < this.shown) { // forward only; go back only when several matches agree we ran well ahead
        const n = this.anchors.slice(-3);
        if (n.length === 3 && n.every((a) => a.i < this.shown - 3 && a.conf > 1.4) && last.t > (this.jumpedAt || 0)) { this.jumpedAt = t; }
        else i = this.shown;
      }
      if (i !== this.shown) { for (let k = i > this.shown ? this.shown + 1 : i; k <= i; k++) this.switches.set(k, t); this.shown = i; if (this.switches.size > 400) this.switches.delete(this.switches.keys().next().value); }
      return i;
    }
    ended(t) { return !this.speaking && this.segs.length > 0 && t - this.segs[this.segs.length - 1].b > 1.6; }
    get finished() { return this.shown >= this.words.length - 2; }

    // live numbers for the overlay
    report() {
      const lags = []; const seen = new Set();
      for (const a of this.anchors.slice(-20)) if (a.first && !seen.has(a.i) && this.switches.has(a.i)) { seen.add(a.i); lags.push(this.switches.get(a.i) - a.t); }
      lags.sort((x, y) => x - y);
      const H = this.hyp.slice(-31, -1), d = H.map((h) => h.now - h.t).sort((x, y) => x - y);
      return { lag: lags.length ? lags[lags.length >> 1] : null, match: H.length ? H.filter((h) => h.hit).length / H.length : null,
        delay: d.length ? d[d.length >> 1] : null, rate: this.line ? this.line.r : this.rate, word: this.shown, of: this.words.length, heard: this.hyp.slice(-6).map((h) => h.raw.toLowerCase()).join(" ") };
    }
  }

  // ------------------------------------------------------------------ voice on/off from loudness, 10 ms at a time
  class Voice {
constructor() { this.peak = -40; this.floor = -60; this.on = false; this.low = 0; this.high = 0; this.n = 0; this.avg = 0; }
    // samples at 16 kHz; calls out(on, sampleIndex)
    feed(x, out) {
      for (let i = 0; i + 160 <= x.length; i += 160) {
        let e = 0; for (let k = i; k < i + 160; k++) e += x[k] * x[k];
        e /= 160; const db = 10 * Math.log10(e + 1e-12);
        this.avg += 0.2 * (e - this.avg); const slow = 10 * Math.log10(this.avg + 1e-12);
        this.peak = Math.max(db, this.peak - 0.02, -48);
        this.floor = Math.max(-90, slow < this.floor ? slow : this.floor + 0.02);   // background noise or room echo
        // off below 32 dB under the voice, or nearer when the background is noisy
        const span = Math.max(12, this.peak - this.floor), rel = Math.min(32, 0.7 * span);
        const loud = db > this.peak - (this.on ? rel : rel - 4);
        if (loud) { this.high++; this.low = 0; if (!this.on && this.high >= 2) { this.on = true; out(true, this.n - 160); } }
        else { this.low++; this.high = 0; if (this.on && this.low >= 13) { this.on = false; out(false, this.n - 12 * 160); } }
        this.n += 160;
      }
    }
  }
  globalThis.JHCore = { Tracker, Voice, spoken, endKind, sim, norm, C, syll, LIGHT };
})();
