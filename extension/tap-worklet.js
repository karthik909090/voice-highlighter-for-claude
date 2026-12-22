// Hands 20 ms slices of the 16 kHz copy to the recogniser. Its own output is left silent.
registerProcessor("tap", class extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(320); this.n = 0; this.port.onmessage = (e) => { this.out = e.data.port; }; }
  process(inputs) {
    const x = inputs[0] && inputs[0][0], len = x ? x.length : 128;
    for (let i = 0; i < len; i++) {
      this.b[this.n++] = x ? x[i] : 0;
      if (this.n === 320) { if (this.out) { const c = this.b.slice(); this.out.postMessage(c, [c.buffer]); } this.n = 0; }
    }
    return true;
  }
});
