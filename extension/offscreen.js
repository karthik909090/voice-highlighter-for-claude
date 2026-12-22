// Listens to a copy of the tab's sound. The sound itself goes straight back to the speakers, unprocessed.
let S = null;
const ports = new Set();
let state = { k: "s", state: "loading" };
const toPage = (m) => { for (const p of ports) try { p.postMessage(m); } catch (e) { ports.delete(p); } };
chrome.runtime.onConnect.addListener((p) => {
  if (p.name !== "jarvis-highlighter") return;
  ports.add(p); p.onDisconnect.addListener(() => ports.delete(p)); p.postMessage(state);
});
const worker = new Worker("listen-worker.js", { type: "module" }); // starts loading the recogniser at once
worker.onmessage = ({ data: m }) => { if (m.k === "s") state = m; toPage(m); };
worker.onerror = (e) => { state = { k: "s", state: "error", why: e.message || "The recogniser could not load." }; toPage(state); };

async function start(streamId, tabId) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: streamId } }, video: false });
  // 1. what you hear: tab -> speakers, nothing in between
  const play = new AudioContext({ latencyHint: "interactive" });
  play.createMediaStreamSource(stream).connect(play.destination);
  await play.resume();
  // 2. a separate 16 kHz copy for the recogniser; it is never connected to the speakers
  const hear = new AudioContext({ sampleRate: 16000, latencyHint: "interactive" });
  await hear.audioWorklet.addModule("tap-worklet.js");
  const tap = new AudioWorkletNode(hear, "tap", { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: "explicit" });
  hear.createMediaStreamSource(stream).connect(tap);
  const mute = new GainNode(hear, { gain: 0 }); tap.connect(mute).connect(hear.destination); // keeps the copy running, silent
  await hear.resume();
  const ch = new MessageChannel();
  tap.port.postMessage({ port: ch.port1 }, [ch.port1]);
  worker.postMessage({ k: "audio", port: ch.port2 }, [ch.port2]);
  const lat = () => worker.postMessage({ k: "latency", s: (play.baseLatency || 0) + (play.outputLatency || 0) }); // e.g. Bluetooth delay
  lat(); const timer = setInterval(lat, 1000);
  stream.getAudioTracks()[0].onended = () => chrome.runtime.sendMessage({ to: "background", cmd: "ended" }).catch(() => {});
  S = { stream, play, hear, timer, tabId };
}
chrome.runtime.onMessage.addListener((m, from, reply) => {
  if (!m || m.to !== "offscreen" || m.cmd !== "start") return;
  start(m.streamId, m.tabId).then(() => reply({ ok: true }), (e) => reply({ ok: false, error: e.message || e.name }));
  return true;
});
