import assert from "node:assert/strict";
import test from "node:test";
import { AnswerCapture, type CaptureMode, type RecorderPort } from "../src/lib/answerCapture.ts";
import { parseKhokhaCommand } from "../src/lib/khokhaCommands.ts";

class FakeRecorder extends EventTarget {
    state: "inactive" | "recording" | "paused" = "inactive";
    mimeType = "audio/webm";
    transitions: string[] = [];
    delay = 0;
    failPause = false;
    emit(name: string) { setTimeout(() => this.dispatchEvent(new Event(name)), this.delay); }
    start() { this.transitions.push("start"); this.state = "recording"; this.emit("start"); }
    pause() { this.transitions.push("pause"); this.state = "paused"; if (!this.failPause) this.emit("pause"); }
    resume() { this.transitions.push("resume"); this.state = "recording"; this.emit("resume"); }
    stop() { this.transitions.push("stop"); this.state = "inactive"; this.emit("stop"); }
    say(text: string) {
        if (this.state !== "recording") return;
        const event = new Event("dataavailable");
        Object.defineProperty(event, "data", { value: new Blob([text]) });
        this.dispatchEvent(event);
    }
}
const port = (recorder: FakeRecorder) => recorder as unknown as RecorderPort;

test("dialogue, replay request and avatar voice never enter the final answer", async () => {
    const recorder = new FakeRecorder();
    let releases = 0;
    const capture = new AnswerCapture(port(recorder), { release: () => ++releases, onMode: () => {} });
    recorder.say("اسأليني تاني قبل البداية");
    await capture.start(); recorder.say("الإجابة الأولى.");
    await capture.pauseForDialogue();
    recorder.say("مغشتش. اسأليني تاني. صوت خوخة.");
    await capture.resumeAnswer(); recorder.say("تكملة الإجابة.");
    const blob = await capture.finish();
    assert.equal(await blob.text(), "الإجابة الأولى.تكملة الإجابة.");
    assert.equal(releases, 1);
    assert.equal(capture.mode, "finished");
});
test("dialogue is not permitted until the asynchronous pause is confirmed", async () => {
    const recorder = new FakeRecorder();
    const modes: CaptureMode[] = [];
    const capture = new AnswerCapture(port(recorder), { release: () => {}, onMode: mode => modes.push(mode) });
    await capture.start(); recorder.delay = 20;
    const paused = capture.pauseForDialogue();
    await Promise.resolve();
    assert.equal(capture.mode, "pausing");
    assert.equal(capture.canDialogue, false);
    assert.ok(!modes.includes("dialogue"));
    await paused;
    assert.equal(capture.mode, "dialogue");
    assert.equal(capture.canDialogue, true);
    capture.dispose();
});
test("pause failure fails closed and stops the microphone instead of opening dialogue", async () => {
    const recorder = new FakeRecorder(); recorder.failPause = true;
    let released = false;
    const capture = new AnswerCapture(port(recorder), { release: () => { released = true; }, onMode: () => {}, timeoutMs: 10 });
    await capture.start();
    await assert.rejects(capture.pauseForDialogue(), /timeout/);
    assert.equal(capture.mode, "error");
    assert.equal(recorder.state, "inactive");
    assert.equal(released, true);
});
test("rapid pause, resume and finish requests are serialized", async () => {
    const recorder = new FakeRecorder();
    const capture = new AnswerCapture(port(recorder), { release: () => {}, onMode: () => {} });
    await capture.start();
    recorder.say("answer");
    await Promise.all([capture.pauseForDialogue(), capture.resumeAnswer(), capture.pauseForDialogue()]);
    assert.deepEqual(recorder.transitions, ["start", "pause", "resume", "pause"]);
    await capture.finish();
    assert.equal(capture.mode, "finished");
});
test("expiry can finalize a paused answer, without needing to resume", async () => {
    const recorder = new FakeRecorder();
    const capture = new AnswerCapture(port(recorder), { release: () => {}, onMode: () => {} });
    await capture.start(); recorder.say("answer");
    await capture.pauseForDialogue();
    assert.equal(await (await capture.finish()).text(), "answer");
    assert.ok(!recorder.transitions.includes("resume"));
});
test("cleanup during a transition prevents late events from reopening the channel", async () => {
    const recorder = new FakeRecorder();
    const capture = new AnswerCapture(port(recorder), { release: () => {}, onMode: () => {} });
    await capture.start(); recorder.delay = 30;
    const paused = capture.pauseForDialogue();
    await Promise.resolve(); capture.dispose();
    await assert.rejects(paused);
    assert.notEqual(capture.mode, "dialogue");
    assert.equal(recorder.state, "inactive");
});
test("bounded local capture clears data and releases the microphone on overflow", async () => {
    const recorder = new FakeRecorder(); let released = false;
    const capture = new AnswerCapture(port(recorder), { release: () => { released = true; }, onMode: () => {}, maximumBytes: 5 });
    await capture.start(); recorder.say("too many bytes");
    assert.equal(capture.mode, "error"); assert.equal(released, true);
    await assert.rejects(capture.finish());
});
test("fixed dialogue commands normalize Arabic without guessing which recording was an answer", () => {
    assert.equal(parseKhokhaCommand("اسأليني تاني"), "repeat");
    assert.equal(parseKhokhaCommand("مغشتش"), "reassure");
    assert.equal(parseKhokhaCommand("جاهزة"), "ready");
    assert.equal(parseKhokhaCommand("ارجع سجل الإجابة"), "resume");
    assert.equal(parseKhokhaCommand("التعليم الإلكتروني له مزايا وعيوب"), "unknown");
});
test("an empty recording is an error, not an apparently successful answer", async () => {
    const recorder = new FakeRecorder(); let released = false;
    const capture = new AnswerCapture(port(recorder), { release: () => { released = true; }, onMode: () => {} });
    await capture.start();
    await assert.rejects(capture.finish(), /empty_answer/);
    assert.equal(capture.mode, "error"); assert.equal(released, true);
});
test("the final chunk flushed by stop is retained before the answer is returned", async () => {
    class FinalChunk extends FakeRecorder {
        stop() { this.say("tail"); super.stop(); }
    }
    const recorder = new FinalChunk();
    const capture = new AnswerCapture(port(recorder), { release: () => {}, onMode: () => {} });
    await capture.start(); recorder.say("first-");
    assert.equal(await (await capture.finish()).text(), "first-tail");
});
