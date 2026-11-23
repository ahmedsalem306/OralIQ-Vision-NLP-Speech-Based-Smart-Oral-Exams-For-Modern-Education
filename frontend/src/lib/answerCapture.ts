/** One answer recording with explicit pauses. Dialogue is excluded before encoding. */
export type CaptureMode = "idle" | "starting" | "answer" | "pausing" | "dialogue" | "resuming" | "finishing" | "finished" | "error";
export type RecorderPort = Pick<MediaRecorder, "state" | "mimeType" | "start" | "pause" | "resume" | "stop" | "addEventListener" | "removeEventListener">;

export class AnswerCapture {
    mode: CaptureMode = "idle";
    private recorder: RecorderPort;
    private release: () => void;
    private notify: (mode: CaptureMode) => void;
    private parts: Blob[] = [];
    private bytes = 0;
    private serial: Promise<unknown> = Promise.resolve();
    private abort = new AbortController();
    private disposed = false;
    private maximumBytes: number;
    private timeoutMs: number;
    private onData: EventListener;
    private onError: EventListener;

    get canDialogue(): boolean {
        return !this.disposed && ((this.mode === "dialogue" && this.recorder.state === "paused")
            || (this.mode === "finished" && this.recorder.state === "inactive"));
    }

    constructor(recorder: RecorderPort, options: { release: () => void; onMode: (mode: CaptureMode) => void; maximumBytes?: number; timeoutMs?: number }) {
        this.recorder = recorder;
        this.release = options.release;
        this.notify = options.onMode;
        this.maximumBytes = options.maximumBytes ?? 12 * 1024 * 1024;
        this.timeoutMs = options.timeoutMs ?? 3000;
        this.onData = (event) => {
            const chunk = (event as BlobEvent).data;
            // Chunks emitted after pause/stop may contain the preceding ANSWER audio.
            // Do not discard them based on UI mode; MediaRecorder.pause excludes dialogue.
            if (this.disposed || this.mode === "error" || !chunk?.size) return;
            this.bytes += chunk.size;
            if (this.bytes > this.maximumBytes) { this.fail(); return; }
            this.parts.push(chunk);
        };
        this.onError = () => this.fail();
        recorder.addEventListener("dataavailable", this.onData);
        recorder.addEventListener("error", this.onError);
    }
    private setMode(mode: CaptureMode) {
        this.mode = mode;
        if (!this.disposed) this.notify(mode);
    }
    private enqueue<T>(task: () => Promise<T>): Promise<T> {
        const pending = this.serial.then(async () => {
            if (this.disposed || this.mode === "error") throw new Error("capture_unavailable");
            try { return await task(); }
            catch (error) { if (!this.disposed) this.fail(); throw error; }
        });
        this.serial = pending.catch(() => undefined);
        return pending;
    }
    private waitFor(eventName: string, action: () => void): Promise<void> {
        return new Promise((resolve, reject) => {
            const cleanup = () => {
                clearTimeout(timer);
                this.recorder.removeEventListener(eventName, ready);
                this.recorder.removeEventListener("error", failed);
                this.abort.signal.removeEventListener("abort", cancelled);
            };
            const ready = () => { cleanup(); resolve(); };
            const failed = () => { cleanup(); reject(new Error("recorder_failed")); };
            const cancelled = () => { cleanup(); reject(new Error("capture_cancelled")); };
            const timer = setTimeout(() => { cleanup(); reject(new Error("recorder_transition_timeout")); }, this.timeoutMs);
            this.recorder.addEventListener(eventName, ready);
            this.recorder.addEventListener("error", failed);
            this.abort.signal.addEventListener("abort", cancelled, { once: true });
            try { action(); } catch (error) { cleanup(); reject(error); }
        });
    }
    private check(expected: RecordingState) {
        if (this.disposed || this.mode === "error" || this.recorder.state !== expected) throw new Error("unexpected_recorder_state");
    }
    private fail() {
        if (this.disposed || this.mode === "error") return;
        this.setMode("error");
        this.abort.abort();
        try { if (this.recorder.state !== "inactive") this.recorder.stop(); } catch { /* tracks are stopped below */ }
        this.release();
        this.parts = [];
    }
    start(): Promise<void> {
        return this.enqueue(async () => {
            if (this.mode !== "idle") throw new Error("answer_already_started");
            this.check("inactive");
            this.setMode("starting");
            await this.waitFor("start", () => this.recorder.start(100));
            this.check("recording");
            this.setMode("answer");
        });
    }
    pauseForDialogue(): Promise<void> {
        return this.enqueue(async () => {
            if (this.mode === "dialogue") return;
            if (this.mode !== "answer") throw new Error("no_active_answer");
            this.check("recording");
            this.setMode("pausing");
            await this.waitFor("pause", () => this.recorder.pause());
            this.check("paused");
            this.setMode("dialogue");
        });
    }
    resumeAnswer(): Promise<void> {
        return this.enqueue(async () => {
            if (this.mode !== "dialogue") throw new Error("dialogue_not_paused");
            this.check("paused");
            this.setMode("resuming");
            await this.waitFor("resume", () => this.recorder.resume());
            this.check("recording");
            this.setMode("answer");
        });
    }
    finish(): Promise<Blob> {
        return this.enqueue(async () => {
            if (this.mode !== "answer" && this.mode !== "dialogue") throw new Error("no_answer_to_finish");
            this.setMode("finishing");
            await this.waitFor("stop", () => this.recorder.stop());
            this.check("inactive");
            const result = new Blob(this.parts, { type: this.recorder.mimeType || "audio/webm" });
            if (!result.size) throw new Error("empty_answer_recording");
            this.parts = [];
            this.release();
            this.setMode("finished");
            return result;
        });
    }
    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.abort.abort();
        this.recorder.removeEventListener("dataavailable", this.onData);
        this.recorder.removeEventListener("error", this.onError);
        try { if (this.recorder.state !== "inactive") this.recorder.stop(); } catch { /* release always runs */ }
        this.release();
        this.parts = [];
    }
}
