export type CaptureMode = "answer" | "side" | "avatar";
type Mode = CaptureMode;
export type Intent = "answer" | "call" | "ready" | "resume" | "ack" | "denial" | "promise" | "camera" | "finish";
type Frame = { pcm: Int16Array; keep: boolean };

export function wav(frames: Int16Array[]): Blob {
  const length = frames.reduce((n, f) => n + f.length, 0);
  const buffer = new ArrayBuffer(44 + length * 2);
  const view = new DataView(buffer);
  function label(at: number, value: string) {
    for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i));
  }
  label(0, "RIFF"); view.setUint32(4, 36 + length * 2, true); label(8, "WAVE");
  label(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, 16000, true); view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  label(36, "data"); view.setUint32(40, length * 2, true);
  const pcm = new Int16Array(buffer, 44);
  let offset = 0;
  for (const frame of frames) { pcm.set(frame, offset); offset += frame.length; }
  return new Blob([buffer], { type: "audio/wav" });
}

/** Keep exam audio locally. Classify short turns separately and discard control turns before upload. */
export class ExamMicrophone {
  private frames: Frame[] = [];
  private pending = new Set<Promise<void>>();
  private context?: AudioContext;
  private node?: AudioWorkletNode;
  private source?: MediaStreamAudioSourceNode;
  private levels: number[] = [];
  private lastSpeechAt = 0;
  private start = -1;
  private boundary = 0;
  private silent = 0;
  private mode: Mode = "answer";
  private generation = 0;
  private drained?: () => void;
  private closed = false;
  get ready() { return !this.closed && this.context?.state === "running"; }
  get speaking() { return Date.now() - this.lastSpeechAt < 600 || this.pending.size > 0; }
  constructor(private classify: (audio: Blob, mode: Mode) => Promise<Intent>,
              private onCommand: (intent: Intent, mode: Mode) => void, private unavailable: () => void) {}
  async open(stream: MediaStream) {
    // Use the device's native rate; the worklet resamples before writing 16 kHz WAV.
    const ctx = this.context = new AudioContext();
    await ctx.audioWorklet.addModule("/khokha/microphone.js?v=20261123-controls");
    this.node = new AudioWorkletNode(ctx, "exam-microphone");
    this.node.port.onmessage = ({ data }) => {
      if (data === null) { this.drained?.(); return; }
      this.frame(data);
    };
    this.source = ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
    this.source.connect(this.node);
    this.node.connect(ctx.destination);
    await ctx.resume();
  }
  beginAnswer() {
    this.generation++;
    this.frames = [];
    this.start = -1;
    this.boundary = 0;
    this.silent = 0;
    this.mode = "answer";
  }
  setMode(mode: Mode) {
    if (mode === this.mode) return;
    this.endTurn();
    this.boundary = this.frames.length;
    this.mode = mode;
  }
  private frame(pcm: Int16Array) {
    // Never transcribe the character's own loudspeaker audio as the student.
    if (this.mode === "avatar") return;
    // Side conversations are only temporary command buffers, never answer evidence.
    if (this.mode === "side" && this.start < 0 && this.frames.length > 160) {
      this.frames = this.frames.filter(f => f.keep);
      this.boundary = this.frames.length;
    }
    this.frames.push({ pcm, keep: this.mode === "answer" });
    const energy = pcm.reduce((n, v) => n + v * v, 0) / pcm.length;
    const rms = Math.sqrt(energy);
    this.levels.push(rms);
    if (this.levels.length > 40) this.levels.shift();
    const floor = [...this.levels].sort((a,b) => a-b)[Math.floor(this.levels.length / 5)] || 0;
    if (rms > Math.max(180, floor * 1.8)) this.lastSpeechAt = Date.now();
    if (energy > 150 ** 2) {
      if (this.start < 0) this.start = Math.max(this.boundary, this.frames.length - 4);
      this.silent = 0;
    } else if (this.start >= 0 && ++this.silent >= 9) this.endTurn();
    // A fan or room noise must never keep a command buffered for the whole exam.
    if (this.start >= 0 && this.frames.length - this.start >= (this.mode === "answer" ? 120 : 64)) this.endTurn();
  }
  private endTurn() {
    if (this.start < 0) return;
    const turn = this.frames.slice(this.start);
    const mode = this.mode;
    const generation = this.generation;
    this.start = -1;
    this.silent = 0;
    this.boundary = this.frames.length;
    if (turn.length < 4 || turn.length > 138 || this.pending.size >= 3) return;
    // Constant fan/hum alone is not a spoken command. Its answer audio stays intact.
    if (turn.length >= 40) {
      const levels = turn.map(f => Math.sqrt(f.pcm.reduce((n,v) => n + v*v, 0) / f.pcm.length));
      const mean = levels.reduce((a,b) => a+b, 0) / levels.length;
      const deviation = Math.sqrt(levels.reduce((n,v) => n + (v-mean)**2, 0) / levels.length);
      if (mean > 150 && deviation / mean < 0.08) return;
    }
    const request = this.classify(wav(turn.map(f => f.pcm)), mode).then(intent => {
      if (intent === "answer" || (intent === "ack" && mode === "answer") || (intent === "ready" && mode === "answer")) return;
      turn.forEach(f => { f.keep = false; });
      if (!this.closed && generation === this.generation) this.onCommand(intent, mode);
    }).catch(() => { if (!this.closed) this.unavailable(); }).finally(() => this.pending.delete(request));
    this.pending.add(request);
  }
  async finish(): Promise<Blob> {
    this.closed = true;
    if (this.node && this.context?.state === "running") {
      await new Promise<void>(resolve => {
        const timer = setTimeout(resolve, 150);
        this.drained = () => { clearTimeout(timer); resolve(); };
        this.node!.port.postMessage("flush");
      });
    }
    this.endTurn();
    this.dispose();
    await Promise.allSettled([...this.pending]);
    return wav(this.frames.filter(f => f.keep).map(f => f.pcm));
  }
  dispose() {
    this.closed = true;
    this.node?.disconnect();
    this.source?.disconnect();
    if (this.node) this.node.port.onmessage = null;
    if (this.context && this.context.state !== "closed") void this.context.close().catch(() => {});
  }
}
