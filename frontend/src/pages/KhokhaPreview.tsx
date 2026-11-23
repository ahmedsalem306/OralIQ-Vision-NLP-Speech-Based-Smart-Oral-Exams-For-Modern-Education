import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, ChevronRight, Headphones, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { Link } from "react-router-dom";
import Logo from "../components/Logo";
import LanguageToggle, { ThemeToggle } from "../components/LanguageToggle";
import { Button } from "../components/ui/button";
import { KhokhaBubble, KhokhaCharacter } from "../components/exam/Khokha";
import { advanceAttention, freshAttention, phaseReaction, type KhokhaReaction } from "../lib/khokha";
import { useI18n } from "../i18n";
import { usePageTitle } from "../lib/usePageTitle";

const QUESTION = { ar: "اذكر ميزة وعيب للتعليم الإلكتروني، واشرح رأيك باختصار.", en: "Name one advantage and one drawback of online learning, and briefly explain your view." };

/** Local-only, simulated interaction. No camera, microphone, account or exam API is used. */
export default function KhokhaPreview() {
    const { l, lang } = useI18n();
    usePageTitle(l("تجربة خوخة", "Meet Khokha"));
    const [reaction, setReaction] = useState<KhokhaReaction>(phaseReaction("info"));
    const [started, setStarted] = useState(false);
    const [voiceOn, setVoiceOn] = useState(false);
    const [speaking, setSpeaking] = useState(false);
    const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
    const [soundError, setSoundError] = useState("");
    const policy = useRef(freshAttention());
    const clock = useRef(0);
    const step = useRef(0);
    const delay = useRef<ReturnType<typeof setTimeout> | null>(null);
    const speech = useRef<SpeechSynthesisUtterance | null>(null);
    useEffect(() => {
        const supported = "speechSynthesis" in window;
        const load = () => setVoices(window.speechSynthesis.getVoices());
        if (supported) {
            load();
            window.speechSynthesis.addEventListener("voiceschanged", load);
        }
        return () => {
            if (supported) {
                window.speechSynthesis.removeEventListener("voiceschanged", load);
                if (speech.current) {
                    speech.current.onstart = null;
                    speech.current.onend = null;
                    speech.current.onerror = null;
                    window.speechSynthesis.cancel();
                }
            }
            if (delay.current) clearTimeout(delay.current);
        };
    }, []);
    const voice = voices.find(v => v.lang.toLowerCase().startsWith(lang === "ar" ? "ar-eg" : "en-gb"))
        ?? voices.find(v => v.lang.toLowerCase().startsWith(lang));
    const act = (next: KhokhaReaction, options: { forceVoice?: boolean; thenListen?: boolean } = {}) => {
        const id = ++step.current;
        if (delay.current) clearTimeout(delay.current);
        if (speech.current) { window.speechSynthesis.cancel(); speech.current = null; }
        setReaction(next);
        setSpeaking(false);
        setSoundError("");
        const listen = () => {
            if (step.current !== id) return;
            setSpeaking(false);
            speech.current = null;
            if (options.thenListen) setReaction(phaseReaction("recording"));
        };
        if ((voiceOn || options.forceVoice) && voice && "speechSynthesis" in window) {
            const utterance = new SpeechSynthesisUtterance(l(next.ar, next.en));
            utterance.voice = voice;
            utterance.lang = voice.lang;
            utterance.rate = 0.95;
            utterance.onstart = () => { if (step.current === id) setSpeaking(true); };
            utterance.onend = listen;
            utterance.onerror = () => {
                if (step.current !== id) return;
                setSoundError(l("الصوت التجريبي غير متاح حاليًا؛ تقدر تكمّل بالتعبيرات والرسائل.", "The trial voice is unavailable. Expressions and messages still work."));
                listen();
            };
            speech.current = utterance;
            window.speechSynthesis.speak(utterance);
        } else if (options.thenListen) delay.current = setTimeout(listen, 2600);
    };
    const start = () => {
        setStarted(true);
        act({ mood: "asking", ar: `يلا نبدأ! ${QUESTION.ar}`, en: `Let's start! ${QUESTION.en}` }, { thenListen: true });
    };
    const lookAway = () => {
        // A click simulates sustained evidence, not a quick glance; virtual time only.
        const startAt = clock.current + 21_000;
        for (let elapsed = 0; elapsed <= 3_200; elapsed += 200) {
            policy.current = advanceAttention(policy.current, "away", startAt + elapsed);
        }
        clock.current = startAt + 3_200;
        if (policy.current.reaction) act(policy.current.reaction);
    };
    const returnToScreen = () => {
        clock.current += 1_100;
        policy.current = advanceAttention(policy.current, null, clock.current);
        act(policy.current.reaction ?? { mood: "thanks", ar: "كده تمام! كمّل وأنا معاك.", en: "That's it! Keep going, I'm here." });
    };
    const reset = () => {
        policy.current = freshAttention(); clock.current = 0;
        setStarted(false);
        act(phaseReaction("info"));
    };
    return <div className="min-h-dvh bg-paper text-ink" dir={lang === "ar" ? "rtl" : "ltr"}>
        <header className="border-b border-rule">
            <div className="mx-auto flex h-20 max-w-6xl items-center justify-between px-5 sm:px-8">
                <Logo height={24} /><div className="flex items-center gap-2"><LanguageToggle compact /><ThemeToggle /></div>
            </div>
        </header>
        <main className="mx-auto max-w-6xl px-5 py-8 sm:px-8 lg:py-12">
            <div className="flex flex-wrap items-end justify-between gap-5">
                <div>
                    <p className="mb-3 text-xs font-extrabold uppercase tracking-[0.12em] text-ink-3">{l("تجربة الشخصية · OralIQ", "CHARACTER PREVIEW · OralIQ")}</p>
                    <h1 className="font-display text-4xl font-semibold sm:text-5xl">{l("قابل خوخة.", "Meet Khokha.")}</h1>
                    <p className="mt-3 max-w-xl leading-relaxed text-ink-2">{l("بتسأل، وبتسمع، وبتعمل عتاب خفيف. جرّب ردود فعلها بنفسك.", "A question, a listening ear, and a playful nudge. Try her reactions for yourself.")}</p>
                </div>
                <span className="rounded-full border border-rule px-3.5 py-2 text-xs font-bold text-ink-3">{l("محاكاة فقط · بدون كاميرا أو ميكروفون", "Simulation only · no camera or microphone")}</span>
            </div>
            <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1.6fr)_minmax(280px,1fr)] lg:gap-12">
                <section className="overflow-hidden rounded-[28px] border border-rule bg-sheet" aria-label={l("خوخة وتجربة المشاعر", "Khokha emotion preview")}>
                    <div className="flex items-center justify-between border-b border-rule px-5 py-3.5 text-sm">
                        <span className="font-bold">{l("خوخة · رفيقك في الامتحان", "Khokha · your exam companion")}</span>
                        <span className="flex items-center gap-1.5 text-xs text-ink-3"><span className="size-1.5 rounded-full bg-pass" />{l("تجربة", "Preview")}</span>
                    </div>
                    <div className="flex min-h-[420px] flex-col items-center justify-center gap-3 px-5 py-7 sm:min-h-[500px]">
                        <KhokhaCharacter mood={reaction.mood} className={`size-[min(68vw,310px)] sm:size-80 ${speaking ? "khokha-speaking" : ""}`} />
                        <div className="w-full max-w-lg" role="status" aria-live="polite"><KhokhaBubble reaction={reaction} large /></div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule px-5 py-4">
                        <button type="button" onClick={reset} className="inline-flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-ink-2 hover:bg-sheet-2"><RotateCcw className="size-4" />{l("من الأول", "Start again")}</button>
                        <button type="button" disabled={!voice} aria-pressed={voiceOn} onClick={() => {
                            setVoiceOn(!voiceOn);
                            if (!voiceOn) act(reaction, { forceVoice: true });
                            else { ++step.current; window.speechSynthesis.cancel(); speech.current = null; setSpeaking(false); }
                        }} className="inline-flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-ink-2 hover:bg-sheet-2 disabled:opacity-50">
                            {voiceOn ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}{l("صوت تجريبي من المتصفح", "Trial browser voice")}
                        </button>
                    </div>
                </section>
                <div>
                    <h2 className="text-lg font-extrabold">{l("جرّب الحوار معاها", "Try a conversation")}</h2>
                    <p className="mt-2 text-sm leading-relaxed text-ink-2">{l("الأزرار بتمثّل أحداث الامتحان. مفيش تسجيل أو تقييم في التجربة دي.", "The buttons simulate exam events. Nothing is recorded or graded here.")}</p>
                    <div className="mt-6 grid gap-3">
                        <Button size="lg" onClick={start} className="justify-between">{l(started ? "اسألي السؤال تاني" : "جاهز، يلا نبدأ", started ? "Ask me again" : "Ready, let's start")}<ChevronRight className="size-4 rtl:rotate-180" /></Button>
                        <Button variant="secondary" size="lg" onClick={() => { setStarted(true); act(phaseReaction("recording")); }} className="justify-between">{l("أنا بجاوب، اسمعيني", "I'm answering, listen")}<Headphones className="size-4" /></Button>
                        <Button variant="secondary" size="lg" onClick={lookAway}>{l("مثّل التفاتة مستمرة بعيد", "Simulate sustained looking away")}</Button>
                        <p className="px-1 text-xs leading-relaxed text-ink-3">{l("جرّب الالتفات ٣ مرات عشان تشوف العتاب الكوميدي. في الامتحان، البصّة العابرة ما تعملش تنبيه.", "Try it three times to see her comic grumpiness. In an exam, a quick glance doesn't trigger a nudge.")}</p>
                        <Button variant="secondary" size="lg" onClick={returnToScreen}>{l("رجعت للشاشة، كمّلي", "I'm back, keep going")}</Button>
                        <Button variant="secondary" size="lg" onClick={() => act(phaseReaction("done"))} className="justify-between">{l("مثّل وصول الإجابة", "Simulate answer received")}<Check className="size-4" /></Button>
                    </div>
                    <div className="mt-7 border-t border-rule pt-5 text-sm leading-relaxed text-ink-2">
                        <p>{l("خوخة بتوجّهك بلطف؛ مش بتحكم إنك غشّيت من اتجاه عينك، ومش هي اللي بتحدد الدرجة.", "Khokha gives gentle guidance. A glance isn't a cheating verdict, and she doesn't decide your grade.")}</p>
                        <p className="mt-3 text-xs text-ink-3">{voice ? l("الصوت هنا للتجربة فقط، وجودته حسب الأصوات المتاحة على جهازك.", "This is a trial voice; its quality depends on the voices available on your device.") : l("الصوت المناسب للغة دي مش متاح على جهازك حاليًا. تجربة المشاعر والرسائل شغالة عادي.", "A voice for this language isn't currently available on your device. Expressions and messages still work.")}</p>
                        {soundError && <p role="alert" className="mt-3 text-warn">{soundError}</p>}
                    </div>
                    <Link to="/" className="mt-6 inline-flex min-h-10 items-center gap-2 text-sm font-bold text-pen"><ArrowRight className="size-4 ltr:rotate-180" />{l("الرجوع للموقع", "Back to OralIQ")}</Link>
                </div>
            </div>
        </main>
    </div>;
}
