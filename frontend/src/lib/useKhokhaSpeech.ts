import { useCallback, useEffect, useRef, useState } from "react";

/** Browser speech output only; it never requests or records microphone input. */
export function useKhokhaSpeech(language: "ar" | "en", canSpeak: () => boolean) {
    const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
    const [enabled, setEnabled] = useState(false);
    const [speaking, setSpeaking] = useState(false);
    const [error, setError] = useState(false);
    const utterance = useRef<SpeechSynthesisUtterance | null>(null);
    const turn = useRef(0);
    const voice = voices.find(v => v.lang.toLowerCase().startsWith(language === "ar" ? "ar-eg" : "en-gb"))
        ?? voices.find(v => v.lang.toLowerCase().startsWith(language));
    const cancel = useCallback(() => {
        ++turn.current;
        if (utterance.current) {
            utterance.current.onstart = null;
            utterance.current.onend = null;
            utterance.current.onerror = null;
            utterance.current = null;
            window.speechSynthesis.cancel();
        }
    }, []);
    const stop = useCallback(() => { cancel(); setSpeaking(false); }, [cancel]);
    useEffect(() => {
        if (!("speechSynthesis" in window)) return;
        const load = () => setVoices(window.speechSynthesis.getVoices());
        load(); window.speechSynthesis.addEventListener("voiceschanged", load);
        return () => { window.speechSynthesis.removeEventListener("voiceschanged", load); cancel(); };
    }, [cancel]);
    const say = useCallback((text: string, force = false) => {
        stop(); setError(false);
        if (!canSpeak() || !(enabled || force) || !voice || !("speechSynthesis" in window)) return;
        const id = turn.current;
        const sound = new SpeechSynthesisUtterance(text);
        sound.voice = voice; sound.lang = voice.lang; sound.rate = 0.95;
        sound.onstart = () => { if (id === turn.current) setSpeaking(true); };
        const end = () => { if (id === turn.current) { utterance.current = null; setSpeaking(false); } };
        sound.onend = end;
        sound.onerror = () => { if (id === turn.current) { setError(true); end(); } };
        utterance.current = sound;
        window.speechSynthesis.speak(sound);
    }, [enabled, voice, stop, canSpeak]);
    return { enabled, setEnabled, speaking, available: Boolean(voice), error, say, stop };
}
