// Starts and stops everything. One click on the toolbar icon = on, another = off.
const get = async () => (await chrome.storage.session.get("run")).run || null;
const set = (run) => (run ? chrome.storage.session.set({ run }) : chrome.storage.session.remove("run"));
let busy = false;

async function badge(text, color, title) {
  await chrome.action.setBadgeText({ text });
  if (color) await chrome.action.setBadgeBackgroundColor({ color });
  await chrome.action.setTitle({ title: title || "Start the voice highlighter" });
}
async function inject(tabId) {
  await chrome.scripting.insertCSS({ target: { tabId }, files: ["page.css"] });
  await chrome.scripting.executeScript({ target: { tabId }, files: ["core.js", "page.js"] });
}
async function stop(note) {
  await set(null);
  if (await chrome.offscreen.hasDocument()) await chrome.offscreen.closeDocument(); // ends the capture; Chrome plays the tab normally again
  await badge(note ? "!" : "", "#b3261e", note);
}
async function start(tab) {
  if (!/^https:\/\/([\w-]+\.)?claude\.ai\//.test(tab.url || "")) return badge("!", "#b3261e", "Open your Claude voice tab first, then click me there.");
  await badge("…", "#6b6a68", "Starting…");
  try {
    if (await chrome.offscreen.hasDocument()) await chrome.offscreen.closeDocument();
    await chrome.offscreen.createDocument({ url: "offscreen.html", reasons: ["USER_MEDIA"], justification: "Listens to the Claude tab on this computer to find the spoken word." });
    await inject(tab.id);
    const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
    const r = await chrome.runtime.sendMessage({ to: "offscreen", cmd: "start", streamId, tabId: tab.id });
    if (!r || !r.ok) throw new Error((r && r.error) || "No answer from the listener.");
    await set({ tabId: tab.id });
    await badge("ON", "#2e7d32", "Highlighting. Click to stop.");
  } catch (e) {
    const m = String((e && e.message) || e);
    await stop(/active stream|capture/i.test(m) ? "Another extension is already using this tab's sound. Stop it, then try again." : "Could not start: " + m);
  }
}
chrome.action.onClicked.addListener(async (tab) => {
  if (busy) return; busy = true;
  try { const run = await get(); if (run && (await chrome.offscreen.hasDocument())) { await stop(); if (run.tabId !== tab.id) await start(tab); } else await start(tab); }
  finally { busy = false; }
});
chrome.commands.onCommand.addListener(async (c) => {
  const run = await get(); if (c === "toggle-overlay" && run) chrome.tabs.sendMessage(run.tabId, { cmd: "overlay" }).catch(() => {});
});
chrome.runtime.onMessage.addListener((m) => { if (m && m.to === "background" && m.cmd === "ended") stop(m.why); });
chrome.tabs.onRemoved.addListener(async (id) => { const run = await get(); if (run && run.tabId === id) stop(); });
chrome.tabs.onUpdated.addListener(async (id, ch) => { // page reloaded while running: put the page script back
  if (ch.status !== "complete") return;
  const run = await get(); if (run && run.tabId === id) inject(id).catch(() => stop("The page changed. Click me again to restart."));
});
