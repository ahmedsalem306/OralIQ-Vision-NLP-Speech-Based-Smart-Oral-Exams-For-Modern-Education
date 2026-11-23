import { AnswerCapture } from "./answerCapture.ts";

export type IsolationReport = { passed: boolean; firstAnswerWindows: number; dialogueWindows: number; secondAnswerWindows: number; decodedSeconds: number };
export function toneWindows(samples: Float32Array, sampleRate: number) {
    const counts = { firstAnswerWindows: 0, dialogueWindows: 0, secondAnswerWindows: 0 };
    const size = 2048;
    for (let offset = 0; offset + size < samples.length; offset += size) {
        let energy = 0;
        for (let i = offset; i < offset + size; ++i) energy += samples[i] ** 2;
        if (energy / size < 0.001) continue;
        const scores = [700, 2900, 1300].map(frequency => {
            let real = 0, imaginary = 0;
            for (let i = 0; i < size; ++i) {
                const windowed = samples[offset + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (size - 1)));
                real += windowed * Math.cos(2 * Math.PI * frequency * i / sampleRate);
                imaginary += windowed * Math.sin(2 * Math.PI * frequency * i / sampleRate);
            }
            return real ** 2 + imaginary ** 2;
        });
        const winner = scores.indexOf(Math.max(...scores));
        if (winner === 0) ++counts.firstAnswerWindows;
        else if (winner === 1) ++counts.dialogueWindows;
        else ++counts.secondAnswerWindows;
    }
    return counts;
}

/** Real browser/codec acceptance test using SILENT virtual input, never the microphone. */
export async function checkSyntheticAnswerIsolation(signal?: AbortSignal): Promise<IsolationReport> {
    if (typeof AudioContext === "undefined" || typeof MediaRecorder === "undefined") throw new Error("audio_test_unavailable");
    const context = new AudioContext();
    const destination = context.createMediaStreamDestination();
    const oscillator = context.createOscillator();
    const gain = context.createGain(); gain.gain.value = 0.25;
    oscillator.connect(gain); gain.connect(destination); // Not connected to speakers.
    const mime = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find(value => MediaRecorder.isTypeSupported(value));
    const recorder = new MediaRecorder(destination.stream, mime ? { mimeType: mime } : undefined);
    const capture = new AnswerCapture(recorder, { release: () => destination.stream.getTracks().forEach(track => track.stop()), onMode: () => {} });
    const wait = (ms: number) => new Promise<void>((resolve, reject) => {
        if (signal?.aborted) { reject(new Error("test_cancelled")); return; }
        const cancel = () => { clearTimeout(timer); reject(new Error("test_cancelled")); };
        const timer = setTimeout(() => { signal?.removeEventListener("abort", cancel); resolve(); }, ms);
        signal?.addEventListener("abort", cancel, { once: true });
    });
    try {
        await context.resume(); oscillator.frequency.value = 700; oscillator.start();
        await capture.start(); await wait(400);
        await capture.pauseForDialogue();
        oscillator.frequency.setValueAtTime(2900, context.currentTime); await wait(500);
        oscillator.frequency.setValueAtTime(1300, context.currentTime);
        await capture.resumeAnswer(); await wait(400);
        const blob = await capture.finish();
        const decoded = await context.decodeAudioData(await blob.arrayBuffer());
        const counts = toneWindows(decoded.getChannelData(0), decoded.sampleRate);
        return { passed: counts.firstAnswerWindows >= 3 && counts.secondAnswerWindows >= 3 && counts.dialogueWindows === 0,
                 ...counts, decodedSeconds: decoded.duration };
    } finally {
        capture.dispose();
        try { oscillator.stop(); } catch { /* already stopped */ }
        oscillator.disconnect(); gain.disconnect();
        await context.close();
    }
}
