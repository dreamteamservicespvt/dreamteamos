// The microphone's numbers, handed to the page in pieces of 20 ms (utils/pcm.MicStream makes 16,000 a second of them).
class DtsMic extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = Math.max(128, Math.round(sampleRate / 50));
    this.piece = new Float32Array(this.size);
    this.filled = 0;
    this.on = true;
    this.port.onmessage = () => { this.on = false; };
  }
  process(inputs) {
    const sound = inputs[0] && inputs[0][0];
    if (sound) {
      for (let i = 0; i < sound.length; i++) {
        this.piece[this.filled++] = sound[i];
        if (this.filled === this.size) {
          this.port.postMessage(this.piece, [this.piece.buffer]);
          this.piece = new Float32Array(this.size);
          this.filled = 0;
        }
      }
    }
    return this.on;
  }
}
registerProcessor("dts-mic", DtsMic);
