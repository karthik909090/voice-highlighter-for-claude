# Voice Highlighter for Claude

A Chrome extension that highlights the word Claude is speaking, as it speaks, in voice mode on claude.ai.

> **Unofficial.** This is an independent personal project. It is not made by, affiliated with, endorsed by or supported by Anthropic. "Claude" is Anthropic's trademark and is used here only to say what the extension works with.

## What it does

- Lights up the current word in Claude's on-screen reply while the voice reads it.
- Recognises speech on your own computer. No audio or text leaves the machine.
- Leaves Claude's text and sound alone.
- Shows a small optional panel with the highlight lag and the share of words matched.

It works in English only, and needs desktop Chrome 116 or later.

## How it works

1. **Tab audio.** When you click the icon, Chrome gives the extension a copy of that tab's sound (`chrome.tabCapture`). The sound goes straight back to your speakers unprocessed, and a separate 16 kHz copy goes to the recogniser.
2. **On-device speech recognition.** A small streaming model (sherpa-onnx, compiled to WebAssembly) reports each word about 0.65 seconds after it starts.
3. **Text alignment.** The extension reads the newest spoken reply from the page and fuzzy-matches the heard words to it, allowing for numbers, contractions and misheard words.
4. **Filling the gap.** Between matches the highlight glides at the measured speaking rate, weighted by word length and syllables. It re-syncs at every match and pause, and normally only moves forward.
5. **Highlighting.** The word is painted with the CSS Custom Highlight API, so the reply's markup is never edited. The panel is one separate element outside Claude's own content.

### Privacy

Nothing leaves your machine. The extension's content security policy blocks its own pages from contacting any website, there are no analytics, and the only thing it saves is whether the panel is showing. It runs on a tab only after you click the icon there.

**Copy log** puts recently heard words on your clipboard for troubleshooting. Read it before you share it, because it contains parts of your conversation.

## Install

It isn't in the Chrome Web Store, so load it by hand:

1. Click **Code**, then **Download ZIP**, and unzip it somewhere permanent. You can also clone the repository.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension` folder.
4. Pin the extension from the puzzle-piece icon in the toolbar.

## Use

1. On your claude.ai voice tab, click the icon or press **Alt+J**. The badge shows **ON**.
2. Click it again to stop.
3. **Alt+Shift+J** shows or hides the panel.

Only one extension can capture a tab's sound at a time. If the badge shows **!**, hover over it for the reason.

## Accuracy

Measured offline on 344 words that were kept out of the tuning (two synthetic readings and two short human recordings):

| | |
|---|---|
| Median lag | 11 ms |
| Typical miss, early or late | 96 ms |
| Exact word lit | 68% of the time |
| Within one word | 97% of the time |

These are test clips, not recordings of Claude's voice. Very slow speech with long pauses in mid-phrase is much less accurate.

## Limits

- It finds replies through labels in claude.ai's page. If the site changes, it may stop working until it is updated.
- It hasn't been widely tested on different computers.

## Licence

[MIT](LICENSE) for this project's own code. The bundled speech engine and model have their own licences, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
