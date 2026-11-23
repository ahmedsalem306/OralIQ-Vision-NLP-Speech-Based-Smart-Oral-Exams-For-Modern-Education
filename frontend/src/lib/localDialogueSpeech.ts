/** Strictly on-device recognition. No automatic language-pack download or cloud fallback. */
type RecognitionResult = { results: ArrayLike<ArrayLike<{ transcript: string }>> };
type LocalRecognition = {
    processLocally: boolean; lang: string; continuous: boolean; interimResults: boolean;
    onresult: ((event: RecognitionResult) => void) | null;
    onerror: (() => void) | null; onend: (() => void) | null;
    start: () => void; stop: () => void; abort: () => void;
};
type LocalConstructor = {
    new(): LocalRecognition;
    available?: (options: { langs: string[]; processLocally: true }) => Promise<string>;
};
export type LocalDialogueSession = { result: Promise<string>; cancel: () => void };

export async function startLocalDialogue(language: string, signal?: AbortSignal): Promise<LocalDialogueSession> {
    if (signal?.aborted) throw new Error("local_speech_cancelled");
    const browser = window as unknown as { SpeechRecognition?: LocalConstructor; webkitSpeechRecognition?: LocalConstructor };
    const Constructor = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    if (!Constructor?.available) throw new Error("local_speech_unavailable");
    if (await Constructor.available({ langs: [language], processLocally: true }) !== "available") throw new Error("local_language_not_installed");
    if (signal?.aborted) throw new Error("local_speech_cancelled");
    const recognizer = new Constructor();
    if (!("processLocally" in recognizer)) throw new Error("local_speech_unavailable");
    recognizer.processLocally = true;
    recognizer.lang = language; recognizer.continuous = false; recognizer.interimResults = false;
    let cancel = () => {};
    const result = new Promise<string>((resolve, reject) => {
        let text = "";
        let complete = false;
        const done = (error?: Error) => {
            if (complete) return;
            complete = true;
            clearTimeout(timer);
            signal?.removeEventListener("abort", cancelled);
            recognizer.onresult = null; recognizer.onend = null; recognizer.onerror = null;
            if (error) { recognizer.abort(); reject(error); }
            else resolve(text);
        };
        const timer = setTimeout(() => done(new Error("local_speech_timeout")), 12_000);
        const cancelled = () => done(new Error("local_speech_cancelled"));
        signal?.addEventListener("abort", cancelled, { once: true });
        cancel = () => done(new Error("local_speech_cancelled"));
        recognizer.onresult = event => { text = event.results[0]?.[0]?.transcript?.trim() ?? ""; recognizer.stop(); };
        recognizer.onerror = () => done(new Error("local_speech_failed"));
        // Resolve only after microphone recognition ends, never at the earlier result event.
        recognizer.onend = () => done();
        try { recognizer.start(); } catch { done(new Error("local_speech_failed")); }
    });
    return { result, cancel };
}
