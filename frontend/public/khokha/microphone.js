// Buffer short PCM frames off the UI thread. The output is intentionally silent.
class ExamMicrophone extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new Int16Array(800);
    this.used = 0;
    this.sum = 0;
    this.count = 0;
    this.phase = 0;
    this.port.onmessage = () => {
      if (this.used) { this.port.postMessage(this.frame.slice(0, this.used)); this.used = 0; }
      this.port.postMessage(null);
    };
  }
  process(inputs) {
    const samples = inputs[0]?.[0];
    if (!samples) return true;
    for (const value of samples) {
      this.sum += value;
      this.count++;
      this.phase += 16000;
      if (this.phase < sampleRate) continue;
      this.phase -= sampleRate;
      this.frame[this.used++] = Math.round(Math.max(-1, Math.min(1, this.sum / this.count)) * 32767);
      this.sum = 0;
      this.count = 0;
      if (this.used === this.frame.length) {
        this.port.postMessage(this.frame, [this.frame.buffer]);
        this.frame = new Int16Array(800);
        this.used = 0;
      }
    }
    return true;
  }
}
registerProcessor("exam-microphone", ExamMicrophone);
