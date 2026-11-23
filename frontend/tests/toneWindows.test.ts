import assert from "node:assert/strict";
import test from "node:test";
import { toneWindows } from "../src/lib/syntheticAnswerCheck.ts";

const tone = (frequency: number) => Float32Array.from({ length: 24000 }, (_, i) => 0.25 * Math.sin(2 * Math.PI * frequency * i / 48000));
test("the codec-check detector distinguishes both answer bands from dialogue", () => {
    const a = toneWindows(tone(700), 48000);
    const b = toneWindows(tone(1300), 48000);
    const dialogue = toneWindows(tone(2900), 48000);
    assert.ok(a.firstAnswerWindows >= 3); assert.equal(a.dialogueWindows, 0);
    assert.ok(b.secondAnswerWindows >= 3); assert.equal(b.dialogueWindows, 0);
    assert.ok(dialogue.dialogueWindows >= 3); assert.equal(dialogue.firstAnswerWindows, 0);
});
test("silence cannot make the browser isolation check appear successful", () => {
    assert.deepEqual(toneWindows(new Float32Array(24000), 48000), { firstAnswerWindows: 0, dialogueWindows: 0, secondAnswerWindows: 0 });
});
