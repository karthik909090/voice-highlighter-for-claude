// The speech recogniser: sherpa-onnx streaming Zipformer, compiled to WebAssembly. Runs entirely here.
import { initASRModule, createOnlineRecognizer } from "./asr/index.js";
import "./core.js";
const RATE = 16000, now = () => Date.now() / 1000, say = (m) => postMessage(m);
let rec, st, fed = 0, seen = 0, live0 = 0, voice, latency = 0, quietFrom = 0, talking = false, queue = [], ready = false;
let lo = [Infinity, Infinity], loAt = 0;      // steadiest estimate of "clock time of sample 0"
for (const k of ["log", "warn", "error", "info", "debug"]) { const f = console[k].bind(console); console[k] = (...a) => { if (!/sherpa|upstream|onnx|encoder|decoder|=/i.test(String(a[0]))) f(...a); }; }

async function bytes(path) { const r = await fetch(new URL(path, import.meta.url)); if (!r.ok) throw new Error("Missing file " + path); return new Uint8Array(await r.arrayBuffer()); }
function feed(x) { st.acceptWaveform(RATE, x); fed += x.length; let did = false; while (rec.isReady(st)) { rec.decode(st); did = true; } return did; }
function clear() { rec.reset(st); seen = 0; }

(async () => {
  const files = ["encoder.onnx", "decoder.onnx", "joiner.onnx", "tokens.txt"];
  const [mod, warm, ...data] = await Promise.all([initASRModule(), bytes("warm/warm.wav"), ...files.map((f) => bytes("model/" + f))]);
  files.forEach((f, i) => mod.FS_createDataFile("/", f, data[i], true, true, true));
  rec = createOnlineRecognizer(mod, { type: 0, featConfig: { sampleRate: RATE, featureDim: 80 },
    modelConfig: { transducer: { encoder: "./encoder.onnx", decoder: "./decoder.onnx", joiner: "./joiner.onnx" }, tokens: "./tokens.txt", numThreads: 1, provider: "cpu", debug: 0 },
    decodingMethod: "greedy_search", maxActivePaths: 4, enableEndpoint: 0 });
  st = rec.createStream();
  // The model misses the first second of a cold start, so it first hears a short bundled clip (you never hear it).
  const w = new Int16Array(warm.buffer, 44, (warm.length - 44) >> 1), f = Float32Array.from(w, (v) => v / 32768);
  const t0 = performance.now();
  for (let i = 0; i < f.length; i += 320) feed(f.subarray(i, i + 320));
  const load = (performance.now() - t0) / (f.length / RATE * 1000);
  clear(); live0 = fed; voice = new JHCore.Voice(); ready = true;
  // sound that arrived while loading is dropped, except the last half second
  queue = queue.slice(-25);
  say({ k: "s", state: "ready", load });
  const q = queue; queue = []; for (const [x, at] of q) audio(x, at);
})().catch((e) => say({ k: "s", state: "error", why: e.message || String(e) }));

function audio(x, at) {
  if (!ready) { queue.push([x, at]); if (queue.length > 60) queue.shift(); return; }
  const did = feed(x), T = (fed - live0) / RATE;
  const z = at - T; if (at - loAt > 5) { lo = [lo[1], Infinity]; loAt = at; } lo[1] = Math.min(lo[1], z);
  const zero = Math.min(lo[0], lo[1]) + latency; // clock time at which sample 0 left the speakers
  voice.feed(x, (on, n) => { talking = on; if (!on) quietFrom = T; say({ k: "v", on, t: zero + n / RATE }); });
  if (did) {
    const g = rec.getResult(st), base = g.start_time - live0 / RATE;
    const tokens = g.tokens.slice(seen).map((s, i) => ({ s, t: zero + base + g.timestamps[seen + i] })); seen = g.tokens.length;
    say({ k: "h", tokens, upto: zero + T, now: now(), slow: now() - at });
    if (!talking && seen && T - quietFrom > 2) clear();
  }
}
onmessage = ({ data: m }) => {
  if (m.k === "latency") latency = Math.min(1, m.s || 0);
  else if (m.k === "audio") m.port.onmessage = (e) => audio(e.data, now());
};
