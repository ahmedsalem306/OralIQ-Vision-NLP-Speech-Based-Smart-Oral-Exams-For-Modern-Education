import { useCallback, useEffect, useRef, useState } from "react";
import { AnswerCapture, type CaptureMode } from "./answerCapture";

/** Local prototype only. There is deliberately no upload or exam API here. */
export function useLocalAnswer() {
    const [mode, setMode] = useState<CaptureMode>("idle");
    const [error, setError] = useState("");
    const [audioUrl, setAudioUrl] = useState("");
    const [secondsLeft, setSecondsLeft] = useState(120);
    const [deadline, setDeadline] = useState<number | null>(null);
    const epoch = useRef(0);
    const capture = useRef<AnswerCapture | null>(null);
    const stream = useRef<MediaStream | null>(null);
    const url = useRef("");
    const endAt = useRef<number | null>(null);
    const finalization = useRef<Promise<void> | null>(null);
    const preparing = useRef(false);

    const release = useCallback(() => {
        stream.current?.getTracks().forEach(track => track.stop());
        stream.current = null;
    }, []);
    const finish = useCallback((): Promise<void> => {
        if (finalization.current) return finalization.current;
        const recorder = capture.current;
        if (!recorder || !["answer", "dialogue", "pausing", "resuming"].includes(recorder.mode)) return Promise.resolve();
        const token = epoch.current;
        const pending = (async () => {
            try {
                const blob = await recorder.finish();
                if (token !== epoch.current) return;
                if (url.current) URL.revokeObjectURL(url.current);
                url.current = URL.createObjectURL(blob);
                setAudioUrl(url.current);
                setDeadline(null);
            } catch (failure) {
                if (token === epoch.current) { setError("capture_failed"); setDeadline(null); }
                throw failure;
            }
        })();
        finalization.current = pending;
        return pending;
    }, []);
    useEffect(() => {
        if (deadline === null) return;
        const tick = () => {
            const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
            setSecondsLeft(remaining);
            if (!remaining) void finish().catch(() => undefined);
        };
        tick();
        const timer = setInterval(tick, 250);
        return () => clearInterval(timer);
    }, [deadline, finish]);
    const startOrResume = useCallback(async () => {
        setError("");
        if (endAt.current !== null && Date.now() >= endAt.current) {
            await finish();
            throw new Error("time_expired");
        }
        if (capture.current) {
            preparing.current = true;
            try { await capture.current.resumeAnswer(); }
            finally { preparing.current = false; }
            return;
        }
        const token = epoch.current;
        preparing.current = true;
        try {
            if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") throw new Error("unsupported_recorder");
            setMode("starting");
            const acquired = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
            if (token !== epoch.current) { acquired.getTracks().forEach(track => track.stop()); throw new Error("capture_cancelled"); }
            stream.current = acquired;
            const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find(value => MediaRecorder.isTypeSupported(value));
            const recorder = new MediaRecorder(acquired, mime ? { mimeType: mime } : undefined);
            capture.current = new AnswerCapture(recorder, { release, onMode: next => { setMode(next); if (next === "error") setError("capture_failed"); } });
            await capture.current.start();
            if (token !== epoch.current) throw new Error("capture_cancelled");
            endAt.current = Date.now() + 120_000;
            setDeadline(endAt.current);
        } catch (failure) {
            release();
            if (token === epoch.current) { setMode("error"); setError("microphone_unavailable"); }
            throw failure;
        } finally { preparing.current = false; }
    }, [finish, release]);
    const ensureDialogue = useCallback(async () => {
        const recorder = capture.current;
        if (!recorder) return;
        if (recorder.mode === "answer") await recorder.pauseForDialogue();
        else if (!["dialogue", "finished"].includes(recorder.mode)) throw new Error("dialogue_not_safe");
    }, []);
    const canTalk = useCallback(() => !preparing.current && (!capture.current || capture.current.canDialogue), []);
    const cleanup = useCallback(() => {
        ++epoch.current;
        capture.current?.dispose(); capture.current = null;
        release();
        if (url.current) URL.revokeObjectURL(url.current);
        url.current = ""; endAt.current = null; finalization.current = null;
    }, [release]);
    const reset = useCallback(() => {
        cleanup(); setMode("idle"); setError(""); setAudioUrl(""); setDeadline(null); setSecondsLeft(120);
    }, [cleanup]);
    useEffect(() => cleanup, [cleanup]);
    return { mode, error, audioUrl, secondsLeft, startOrResume, ensureDialogue, canTalk, finish, reset };
}
