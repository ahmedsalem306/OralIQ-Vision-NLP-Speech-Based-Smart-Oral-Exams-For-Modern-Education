import assert from "node:assert/strict";
import test from "node:test";
import { startLocalDialogue } from "../src/lib/localDialogueSpeech.ts";

class LocalRecognizer {
    static instances: LocalRecognizer[] = [];
    static status = "available";
    static async available(options: { langs: string[]; processLocally: boolean }) {
        assert.equal(options.processLocally, true);
        return LocalRecognizer.status;
    }
    processLocally = false;
    lang = ""; continuous = false; interimResults = false;
    onresult: ((event: { results: { transcript: string }[][] }) => void) | null = null;
    onerror: (() => void) | null = null;
    onend: (() => void) | null = null;
    started = false; stopped = false; aborted = false;
    constructor() { LocalRecognizer.instances.push(this); }
    start() { assert.equal(this.processLocally, true); this.started = true; }
    stop() { this.stopped = true; }
    abort() { this.aborted = true; }
}
async function browser(task: () => Promise<void>, recognition: unknown = LocalRecognizer) {
    const previous = Reflect.get(globalThis, "window");
    LocalRecognizer.instances = []; LocalRecognizer.status = "available";
    Reflect.set(globalThis, "window", { SpeechRecognition: recognition });
    try { await task(); }
    finally { if (previous === undefined) Reflect.deleteProperty(globalThis, "window"); else Reflect.set(globalThis, "window", previous); }
}
test("recognition is explicitly local and results wait for microphone end", async () => {
    await browser(async () => {
        const session = await startLocalDialogue("ar-EG");
        const recognition = LocalRecognizer.instances[0];
        let completed = false;
        const result = session.result.then(value => { completed = true; return value; });
        recognition.onresult?.({ results: [[{ transcript: "اسأليني تاني" }]] });
        await Promise.resolve();
        assert.equal(recognition.processLocally, true);
        assert.equal(recognition.stopped, true);
        assert.equal(completed, false);
        recognition.onend?.();
        assert.equal(await result, "اسأليني تاني");
    });
});
test("a missing language pack does not start recording or download anything", async () => {
    await browser(async () => {
        LocalRecognizer.status = "downloadable";
        await assert.rejects(startLocalDialogue("ar-EG"), /not_installed/);
        assert.equal(LocalRecognizer.instances.length, 0);
    });
});
test("a legacy cloud recognizer is rejected instead of silently used", async () => {
    let starts = 0;
    class CloudOnly { start() { ++starts; } }
    await browser(async () => {
        await assert.rejects(startLocalDialogue("ar-EG"), /unavailable/);
        assert.equal(starts, 0);
    }, CloudOnly);
});
test("cancelling the page aborts recognition and cannot return a late command", async () => {
    await browser(async () => {
        const controller = new AbortController();
        const session = await startLocalDialogue("ar-EG", controller.signal);
        const result = assert.rejects(session.result, /cancelled/);
        controller.abort();
        await result;
        assert.equal(LocalRecognizer.instances[0].aborted, true);
        assert.equal(LocalRecognizer.instances[0].onresult, null);
    });
});
test("cancellation while checking the language pack never opens a microphone", async () => {
    const controller = new AbortController();
    class Delayed extends LocalRecognizer {
        static async available() { controller.abort(); return "available"; }
    }
    await browser(async () => {
        await assert.rejects(startLocalDialogue("ar-EG", controller.signal), /cancelled/);
        assert.equal(LocalRecognizer.instances.length, 0);
    }, Delayed);
});
