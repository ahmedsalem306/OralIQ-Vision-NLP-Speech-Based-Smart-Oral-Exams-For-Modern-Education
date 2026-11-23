import { useCallback, useEffect, useRef, useState } from "react";
import { Check, MessageCircle, Mic, Pause, RotateCcw, Send, Square, Volume2, VolumeX } from "lucide-react";
import Logo from "../components/Logo";
import LanguageToggle, { ThemeToggle } from "../components/LanguageToggle";
import { Button } from "../components/ui/button";
import { KhokhaBubble, KhokhaCharacter } from "../components/exam/Khokha";
import { useI18n } from "../i18n";
import { phaseReaction, type KhokhaReaction } from "../lib/khokha";
import { parseKhokhaCommand } from "../lib/khokhaCommands";
import { useLocalAnswer } from "../lib/useLocalAnswer";
import { useKhokhaSpeech } from "../lib/useKhokhaSpeech";
import { startLocalDialogue, type LocalDialogueSession } from "../lib/localDialogueSpeech";
import { usePageTitle } from "../lib/usePageTitle";
import { cn } from "../lib/utils";
import { checkSyntheticAnswerIsolation, type IsolationReport } from "../lib/syntheticAnswerCheck";

const QUESTION = { ar: "اذكر ميزة وعيب للتعليم الإلكتروني، واشرح رأيك باختصار.", en: "Name one advantage and one drawback of online learning, and briefly explain your view." };
const busyModes = ["starting", "pausing", "resuming", "finishing"];

export default function KhokhaConversationPreview() {
    const { l, lang } = useI18n();
    usePageTitle(l("خوخة · الحوار والإجابة", "Khokha · dialogue and answer"));
    const answer = useLocalAnswer();
    const speech = useKhokhaSpeech(lang, answer.canTalk);
    const stopSpeech = speech.stop;
    const [reaction, setReaction] = useState<KhokhaReaction>(phaseReaction("info"));
    const [text, setText] = useState("");
    const [busy, setBusy] = useState(false);
    const [listening, setListening] = useState(false);
    const [notice, setNotice] = useState("");
    const [asked, setAsked] = useState(false);
    const [mouthTest, setMouthTest] = useState(false);
    const [isolation, setIsolation] = useState<IsolationReport | null>(null);
    const operation = useRef(false);
    const lifecycle = useRef(new AbortController());
    const voiceSession = useRef<LocalDialogueSession | null>(null);
    const mouthTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const reminders = useRef(0);
    const cancelDialogueVoice = useCallback(() => {
        voiceSession.current?.cancel(); voiceSession.current = null;
    }, []);
    useEffect(() => {
        const controller = new AbortController(); lifecycle.current = controller;
        return () => { controller.abort(); cancelDialogueVoice(); if (mouthTimer.current) clearTimeout(mouthTimer.current); };
    }, [cancelDialogueVoice]);
    useEffect(() => {
        if (answer.mode === "finished" || answer.mode === "error") {
            stopSpeech(); cancelDialogueVoice();
        }
    }, [answer.mode, stopSpeech, cancelDialogueVoice]);
    const locked = busy || busyModes.includes(answer.mode);
    const recording = answer.mode === "answer";
    const finished = answer.mode === "finished";
    const say = (next: KhokhaReaction) => {
        setReaction(next); speech.say(l(next.ar, next.en));
    };
    const run = async (task: (signal: AbortSignal) => Promise<void>) => {
        if (operation.current) return;
        operation.current = true; setBusy(true); setNotice("");
        const signal = lifecycle.current.signal;
        try { await task(signal); }
        catch (failure) {
            if (!signal.aborted) setNotice(failure instanceof Error && failure.message === "time_expired"
                ? l("وقت التجربة خلص. تقدر تسمع الإجابة أو تبدأ تجربة جديدة.", "The trial time is over. Play your answer or start again.")
                : l("تعذّر إتمام الخطوة بأمان. راجع إذن الميكروفون، أو ابدأ التجربة من الأول.", "The step couldn't complete safely. Check microphone permission or start again."));
        } finally {
            operation.current = false;
            if (!signal.aborted) { setBusy(false); setListening(false); }
        }
    };
    const prepareDialogue = async () => {
        // The native PAUSE event must arrive before speech or conversation input begins.
        await answer.ensureDialogue();
        speech.stop();
    };
    const respond = (input: string) => {
        switch (parseKhokhaCommand(input)) {
            case "ready":
            case "repeat":
                setAsked(true);
                say({ mood: "asking", ar: `تمام، اسمع السؤال: ${QUESTION.ar} لما تكون جاهز اضغط تسجيل الإجابة.`, en: `${QUESTION.en} When you're ready, press Record answer.` });
                break;
            case "reassure":
                say({ mood: "thanks", ar: "ولا يهمك، أنا بفكّرك بالكاميرا بس. نرجع للإجابة؟ اضغط كمّل التسجيل.", en: "No worries, just a camera reminder. Press Continue recording when you're ready." });
                break;
            case "resume":
                say({ mood: "welcome", ar: "يلا نكمّل! اضغط زرار تسجيل الإجابة، والتسجيل يبدأ بعده.", en: "Let's continue! Press Record answer; recording starts after that." });
                break;
            default:
                say({ mood: "listening", ar: "في التجربة دي فاهمة جمل محددة: جاهز، اسأليني تاني، مغشتش، ونكمّل. جرّب واحدة منهم.", en: "This prototype understands fixed commands: ready, repeat the question, reassure me, and continue." });
        }
    };
    const command = (value: string) => void run(async signal => {
        await prepareDialogue(); if (signal.aborted) return;
        respond(value); setText("");
    });
    const record = () => void run(async signal => {
        cancelDialogueVoice(); speech.stop();
        // Quiet guard after output cancellation; headphones remain recommended for speaker echo.
        await new Promise(resolve => setTimeout(resolve, 400));
        if (signal.aborted) return;
        await answer.startOrResume();
        if (signal.aborted) return;
        setReaction(phaseReaction("recording")); setMouthTest(false);
    });
    const talk = () => void run(async signal => {
        await prepareDialogue(); if (signal.aborted) return;
        say({ mood: "listening", ar: "الإجابة واقفة مؤقتًا. تقدر تكلمني دلوقتي، والكلام ده مش داخل ملف الإجابة.", en: "Answer recording is paused. You can talk to me now; dialogue is outside your answer." });
    });
    const remind = () => void run(async signal => {
        await prepareDialogue(); if (signal.aborted) return;
        ++reminders.current;
        say({ mood: reminders.current >= 3 ? "grumpy" : "reminder", ar: reminders.current >= 3
            ? "يا بطل، ارجعلي هنا! تسجيل الإجابة واقف لحد ما تضغط كمّل."
            : "إنت بتبص بعيد ليه يا بطل؟ خلّينا قدّام الكاميرا. وقّفت تسجيل الإجابة عشان نتكلم.",
        en: "Stay with me! I paused answer recording so we can talk. Press Continue when you're ready." });
    });
    const listenLocally = () => void run(async signal => {
        await prepareDialogue();
        await new Promise(resolve => setTimeout(resolve, 400));
        if (signal.aborted) return;
        try {
            const session = await startLocalDialogue(lang === "ar" ? "ar-EG" : "en-US", signal);
            voiceSession.current = session; setListening(true);
            const result = await session.result;
            voiceSession.current = null; setListening(false);
            if (signal.aborted) return;
            if (result) { setText(result); respond(result); }
            else setNotice(l("ماسمعتش جملة واضحة. جرّب تاني أو اكتبها.", "No clear phrase was recognized. Try again or type it."));
        } catch (failure) {
            if (!signal.aborted) setNotice(failure instanceof Error && failure.message === "local_speech_cancelled"
                ? l("الاستماع وقف. تسجيل الإجابة لسه واقف لحد ما تضغط كمّل.", "Listening stopped. Answer recording stays paused until you press Continue.")
                : l("التعرف الصوتي المحلي بالعربي غير متاح على جهازك حاليًا. استخدم الكتابة أو الأزرار؛ مش هنحوّل صوتك لخدمة خارجية تلقائيًا.", "On-device speech recognition isn't available here. Type or use a button; we won't switch your voice to a cloud service."));
        }
    });
    const finish = () => void run(async signal => {
        cancelDialogueVoice(); speech.stop();
        await answer.finish();
        if (!signal.aborted) setReaction({ mood: "thanks", ar: "خلصنا! شغّل ملف الإجابة اللي تحت واسمع إيه اللي اتسجّل.", en: "Done! Play the answer below and check what was recorded." });
    });
    const checkIsolation = () => void run(async signal => {
        await prepareDialogue(); if (signal.aborted) return;
        try {
            const report = await checkSyntheticAnswerIsolation(signal);
            if (!signal.aborted) setIsolation(report);
        } catch {
            if (!signal.aborted) setNotice(l("المتصفح ماقدرش يكمل فحص صيغة الصوت. الفحص ده مش محتاج إذن ميكروفون، ومحتاج تجربة على متصفح مدعوم.", "This browser couldn't complete the audio-format test. It doesn't require microphone permission; verify it in a supported browser."));
        }
    });
    const reset = () => {
        if (operation.current) return;
        speech.stop(); cancelDialogueVoice(); answer.reset();
        setReaction(phaseReaction("info")); setNotice(""); setText(""); setAsked(false); reminders.current = 0;
    };
    const displayReaction = finished ? { mood: "thanks" as const, ar: "ملف الإجابة جاهز. اسمعه وتأكد إن الحوار خارج التسجيل.", en: "Your answer file is ready. Play it to check that dialogue was excluded." } : reaction;
    const clock = `${String(Math.floor(answer.secondsLeft / 60)).padStart(2, "0")}:${String(answer.secondsLeft % 60).padStart(2, "0")}`;
    return <div className="min-h-dvh bg-paper text-ink" dir={lang === "ar" ? "rtl" : "ltr"}>
        <header className="border-b border-rule"><div className="mx-auto flex h-20 max-w-6xl items-center justify-between px-5 sm:px-8"><Logo height={24} /><div className="flex items-center gap-2"><LanguageToggle compact /><ThemeToggle /></div></div></header>
        <main className="mx-auto max-w-6xl px-5 py-8 sm:px-8 lg:py-10">
            <p className="text-xs font-extrabold tracking-wide text-ink-3">{l("تجربة محلية · خوخة", "LOCAL PROTOTYPE · KHOKHA")}</p>
            <h1 className="mt-3 font-display text-3xl font-semibold sm:text-4xl">{l("نتكلم سوا. ونسجّل الإجابة لوحدها.", "Talk together. Record only the answer.")}</h1>
            <p className="mt-3 max-w-3xl leading-relaxed text-ink-2">{l("جاهز؟ خوخة تسأل. اضغط تسجيل الإجابة لما تبدأ تجاوب، وأكلم خوخة قبل أي حوار جانبي.", "Ready? Khokha asks. Record when you answer, and press Talk to Khokha before a side conversation.")}</p>
            <div className="mt-7 grid gap-7 lg:grid-cols-[minmax(0,1.35fr)_minmax(310px,1fr)]">
                <section className="overflow-hidden rounded-[26px] border border-rule bg-sheet" aria-label={l("خوخة المتحركة", "Animated Khokha")}>
                    <div className={cn("flex items-center justify-between gap-3 border-b border-rule px-5 py-3.5 text-sm font-bold", recording ? "bg-mark-wash text-mark" : "bg-pen-wash text-ink")}>
                        <span className="flex items-center gap-2"><span className={cn("size-2 rounded-full", recording ? "bg-mark" : "bg-pen")} />{l(recording ? "وضع الإجابة · الميكروفون بيتسجّل" : locked ? "بنغيّر الوضع…" : "وضع الحوار · خارج ملف الإجابة", recording ? "ANSWER · microphone is recording" : locked ? "Switching channels…" : "DIALOGUE · outside the answer file")}</span>
                        <span role="timer" aria-live="off" dir="ltr" className="tabular">{clock}</span>
                    </div>
                    <div className="flex min-h-[440px] flex-col items-center justify-center px-5 py-5">
                        <KhokhaCharacter mood={displayReaction.mood} speaking={!recording && !finished && (speech.speaking || mouthTest)} className="h-72 w-64 sm:h-80 sm:w-72" />
                        <div className="w-full max-w-lg" role="status" aria-live="polite"><KhokhaBubble reaction={displayReaction} large /></div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rule px-4 py-3">
                        <button type="button" disabled={locked || recording || !speech.available} aria-pressed={speech.enabled} onClick={() => { speech.setEnabled(!speech.enabled); if (!speech.enabled) speech.say(l(reaction.ar, reaction.en), true); else speech.stop(); }} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-bold hover:bg-sheet-2 disabled:opacity-45">{speech.enabled ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}{l("صوت المتصفح التجريبي", "Trial browser voice")}</button>
                        <button type="button" disabled={recording || locked} onClick={() => { setMouthTest(true); if (mouthTimer.current) clearTimeout(mouthTimer.current); mouthTimer.current = setTimeout(() => setMouthTest(false), 3000); }} className="min-h-11 rounded-lg px-2 text-xs font-bold text-ink-3 hover:bg-sheet-2 disabled:opacity-45">{l("جرّب حركة الفم", "Try mouth movement")}</button>
                    </div>
                </section>
                <div>
                    <div className="rounded-2xl border border-rule bg-sheet px-5 py-4">
                        <p className="text-xs font-extrabold text-ink-3">{l("سؤال التجربة", "TRIAL QUESTION")}</p>
                        <p className="mt-2 font-semibold leading-relaxed">{asked ? l(QUESTION.ar, QUESTION.en) : l("خوخة هتسألك لما تقولها جاهز.", "Khokha will ask when you say you're ready.")}</p>
                    </div>
                    <div className="mt-4 grid gap-3">
                        <Button size="lg" disabled={locked || recording || finished} onClick={() => command("جاهز")}>{l("جاهز، اسأليني", "Ready, ask me")}</Button>
                        <Button size="lg" variant={recording ? "secondary" : "primary"} disabled={locked || recording || finished || !asked || answer.mode === "error"} onClick={record}><Mic className="size-4" />{l(answer.mode === "dialogue" ? "كمّل تسجيل الإجابة" : "ابدأ تسجيل الإجابة", answer.mode === "dialogue" ? "Continue recording answer" : "Record answer")}</Button>
                        <Button size="lg" variant="secondary" disabled={locked || finished || answer.mode === "error"} onClick={talk}><Pause className="size-4" />{l("أكلم خوخة — وقف التسجيل مؤقتًا", "Talk to Khokha — pause answer")}</Button>
                        <Button size="lg" variant="secondary" disabled={locked || !["answer", "dialogue"].includes(answer.mode)} onClick={finish}><Square className="size-4" />{l("خلصت، جهّز ملف الإجابة", "Done, prepare my answer file")}</Button>
                    </div>
                    {recording && <p className="mt-3 rounded-xl bg-warn-wash p-3 text-xs font-semibold leading-relaxed text-warn">{l("قبل ما تقول «اسأليني تاني» أو ترد على خوخة، اضغط «أكلم خوخة». أي كلام قبل تأكيد الوقف بيكون ضمن تسجيل الإجابة.", "Before asking for a repeat or replying to Khokha, press Talk to Khokha. Speech before the pause is confirmed is part of the answer.")}</p>}
                    <section className="mt-5 border-t border-rule pt-5" aria-label={l("الحوار المنفصل", "Separate dialogue")}>
                        <h2 className="flex items-center gap-2 text-sm font-extrabold"><MessageCircle className="size-4" />{l("كلامي مع خوخة", "My dialogue with Khokha")}</h2>
                        <div className="mt-3 flex flex-wrap gap-2">{["اسأليني تاني", "مغشتش", "نكمل"].map((value, index) => <button key={value} type="button" disabled={locked} onClick={() => command(value)} className="min-h-11 rounded-xl border border-rule bg-sheet px-3 text-sm font-bold hover:bg-sheet-2 disabled:opacity-45">{l(value, ["Ask again", "I wasn't cheating", "Let's continue"][index])}</button>)}</div>
                        <form className="mt-3 flex gap-2" onSubmit={event => { event.preventDefault(); if (text.trim()) command(text); }}>
                            <input value={text} maxLength={300} disabled={locked || recording} onChange={event => setText(event.target.value)} aria-label={l("اكتب طلبك لخوخة", "Type a request to Khokha")} placeholder={l("اكتب مثلًا: اسأليني تاني", "For example: repeat the question")} className="min-h-11 min-w-0 flex-1 rounded-xl border border-rule bg-sheet px-3 text-sm outline-offset-2 disabled:opacity-45" />
                            <Button type="submit" variant="secondary" size="icon" disabled={locked || recording || !text.trim()} aria-label={l("إرسال لخوخة", "Send to Khokha")}><Send className="size-4" /></Button>
                        </form>
                        <Button variant="ghost" className="mt-2 w-full" disabled={locked || recording || finished} onClick={listenLocally}><Mic className="size-4" />{listening ? l("بسمعك محليًا…", "Listening on device…") : l("جرّب طلب بصوتك — محلي فقط", "Try a voice command — on device only")}</Button>
                        {listening && <Button variant="secondary" className="mt-2 w-full" onClick={cancelDialogueVoice}>{l("إيقاف الاستماع", "Stop listening")}</Button>}
                        <p className="mt-2 text-xs leading-relaxed text-ink-3">{l("الكتابة والأزرار شغّالين. الطلب الصوتي يحتاج تعرفًا محليًا مثبتًا في المتصفح؛ مفيش تحويل تلقائي لخدمة خارجية.", "Typing and buttons work. Voice input needs installed on-device browser recognition; there is no automatic cloud fallback.")}</p>
                    </section>
                    <div className="mt-5 flex flex-wrap gap-2 border-t border-rule pt-4">
                        <Button size="sm" variant="secondary" disabled={locked || finished} onClick={remind}>{l("مثّل تنبيه الالتفات بعيد", "Simulate a look-away reminder")}</Button>
                        <Button size="sm" variant="ghost" disabled={locked} onClick={reset}><RotateCcw className="size-4" />{l("تجربة جديدة", "Start again")}</Button>
                    </div>
                    <div className="mt-4 border-t border-rule pt-4">
                        <Button size="sm" variant="ghost" disabled={locked || recording} onClick={checkIsolation}>{l("افحص الفصل بدون فتح الميكروفون", "Test isolation without microphone")}</Button>
                        {isolation && <p role="status" className={cn("mt-2 text-sm font-bold", isolation.passed ? "text-pass" : "text-warn")}>
                            {isolation.passed ? l("الفصل نجح: مقطعا الإجابة موجودان، وصوت الحوار مستبعد.", "Passed: both answer sections are present; dialogue was excluded.") : l("فحص الفصل محتاج مراجعة على المتصفح ده؛ ما نعتمدش عليه قبل الاختبار.", "Isolation needs review in this browser before relying on it.")}
                        </p>}
                        {isolation && <details className="mt-2 text-xs text-ink-3"><summary className="cursor-pointer py-2">{l("تفاصيل فحص الفصل", "Isolation check details")}</summary><pre dir="ltr" className="overflow-x-auto rounded-lg bg-sheet-2 p-3">{JSON.stringify(isolation, null, 2)}</pre></details>}
                    </div>
                    {(notice || answer.error || speech.error) && <p role="alert" className="mt-4 rounded-xl bg-warn-wash p-3 text-sm leading-relaxed text-warn">{notice || l(answer.error ? "التسجيل التجريبي محتاج إذن الميكروفون أو إعادة بدء. مفيش حاجة اتبعتت للسيرفر." : "الصوت التجريبي مش متاح حاليًا؛ تقدر تكمل بالرسائل.", answer.error ? "Check microphone permission or restart. Nothing was uploaded." : "Trial speech is unavailable; messages still work.")}</p>}
                </div>
            </div>
            {answer.audioUrl && <section className="mt-7 rounded-2xl border border-rule bg-sheet p-5" aria-label={l("ملف الإجابة فقط", "Answer-only recording")}>
                <h2 className="flex items-center gap-2 font-extrabold"><Check className="size-5 text-pass" />{l("اسمع الإجابة لوحدها", "Play only the answer")}</h2>
                <p className="mt-2 text-sm text-ink-2">{l("ده تسجيل محلي على جهازك. الكلام اللي حصل أثناء وضع الحوار مش بيُضاف للملف، ومفيش رفع أو تصحيح.", "This is a local recording. Dialogue-mode speech is excluded; there is no upload or grading.")}</p>
                <audio controls src={answer.audioUrl} className="mt-4 w-full" />
            </section>}
            <footer className="mt-7 border-t border-rule pt-5 text-xs leading-relaxed text-ink-3">
                {l("دي تجربة محلية: الميكروفون يفتح لما تضغط تسجيل الإجابة أو تجربة الطلب الصوتي. التسجيل في ذاكرة الصفحة ويتحذف مع إغلاقها. دقيقتا التجربة لا يتوقفان أثناء الحوار. استخدم سماعات لتقليل رجوع صوت خوخة للميكروفون. تحريك الفم هنا تقريبي مع وقت النطق، وليس مزامنة حروف دقيقة.", "Local prototype: microphone access starts only after a recording or voice-input click. Audio stays in page memory and is discarded on close. The two-minute trial clock continues during dialogue. Use headphones to reduce speaker echo. Mouth movement follows speech activity, not exact phoneme timing.")}
            </footer>
        </main>
    </div>;
}
