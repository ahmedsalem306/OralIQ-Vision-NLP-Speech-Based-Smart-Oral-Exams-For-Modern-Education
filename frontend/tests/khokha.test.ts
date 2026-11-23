import assert from "node:assert/strict";
import test from "node:test";
import { advanceAttention, attentionKind, freshAttention, phaseReaction } from "../src/lib/khokha.ts";

function sustain(start = 0, initial = freshAttention()) {
    let state = initial;
    for (let t = start; t <= start + 3200; t += 200) state = advanceAttention(state, "away", t);
    return state;
}

test("a quick glance and natural short gaps never produce a warning", () => {
    let state = freshAttention();
    for (let t = 0; t < 900; t += 100) state = advanceAttention(state, "away", t);
    state = advanceAttention(state, null, 1900);
    assert.equal(state.reaction, null);
    assert.equal(state.nudges.length, 0);
    assert.equal(state.kind, null);
});
test("popup gaps are bridged, but warnings have a 20 second cooldown", () => {
    let state = freshAttention();
    for (let t = 0; t <= 4000; t += 100) state = advanceAttention(state, t % 1500 < 1000 ? "away" : null, t);
    assert.equal(state.reaction?.mood, "reminder");
    assert.equal(state.nudges.length, 1);
    state = sustain(5000, state);
    assert.equal(state.nudges.length, 1);
});
test("comic grumpiness requires three sustained incidents and never claims cheating", () => {
    let state = sustain();
    assert.equal(state.reaction?.mood, "reminder");
    state = sustain(24000, state);
    assert.equal(state.reaction?.mood, "reminder");
    state = sustain(48000, state);
    assert.equal(state.reaction?.mood, "grumpy");
    assert.doesNotMatch(state.reaction!.ar, /غش/);
    state = advanceAttention(state, null, 53000);
    assert.equal(state.reaction?.mood, "thanks");
});
test("old incidents age out instead of punishing the rest of the exam", () => {
    let state = sustain();
    state = sustain(24000, state);
    state = sustain(120000, state);
    assert.equal(state.nudges.length, 1);
    assert.equal(state.reaction?.mood, "reminder");
});
test("covered-face visibility is never converted into a gaze or identity claim", () => {
    for (const signal of ["gaze_left", "head_turn_right", "no_face", "face_mismatch"]) {
        assert.equal(attentionKind(signal, true), null);
    }
    assert.equal(attentionKind("face_mismatch", false), null);
    assert.equal(attentionKind("gaze_left", false), "away");
});
test("an answer being received is distinct from grading or pass/fail", () => {
    const waiting = phaseReaction("processing");
    const arrived = phaseReaction("done");
    assert.match(waiting.ar, /بنبعت/);
    assert.match(arrived.ar, /وصلت/);
    assert.doesNotMatch(arrived.ar, /ناجح|إجابة صحيحة|100/);
});
