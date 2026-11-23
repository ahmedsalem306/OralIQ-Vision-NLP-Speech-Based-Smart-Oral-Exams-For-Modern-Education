import { useEffect, useState } from "react";
import { ArrowLeft, Check, Download, Hand, Heart, MessageCircle, Pause, RotateCcw, Sparkles, VolumeX } from "lucide-react";
import Logo from "../components/Logo";
import Khokha3DStage, { type KhokhaStageStatus } from "../components/exam/Khokha3DStage";
import type { KhokhaMood } from "../lib/khokha";
import concept from "../assets/khokha/khokha-3d-concept-v1.png";
import model from "../assets/khokha/khokha-v1.glb?url";
import { usePageTitle } from "../lib/usePageTitle";
import "./Khokha3DPreview.css";

const states: Array<{ mood: KhokhaMood; name: string; line: string; icon: typeof Hand }> = [
    { mood: "welcome", name: "ترحيب", line: "أهلًا بيك! أنا خوخة، وهنمشي الامتحان سوا خطوة خطوة.", icon: Hand },
    { mood: "asking", name: "بسأل", line: "دكتورك بعتني أسألك… جاهز نبدأ السؤال الأول؟", icon: MessageCircle },
    { mood: "listening", name: "بسمعك", line: "خد وقتك. أنا معاك وبسمعك، كمّل فكرتك.", icon: Heart },
    { mood: "reminder", name: "بفكّرك", line: "يا بطل، خلّينا قدّام الكاميرا ونكمّل سوا.", icon: Sparkles },
    { mood: "grumpy", name: "زعلانة شوية", line: "إيه يا بطل، رحت فين؟ ارجعلي هنا نخلّص السؤال!", icon: Pause },
    { mood: "thanks", name: "بشجّعك", line: "تمام، شكرًا ليك! نكمّل السؤال اللي بعده؟", icon: Check },
];

export default function Khokha3DPreview() {
    usePageTitle("خوخة · استوديو الشخصية ثلاثية الأبعاد");
    const [mood, setMood] = useState<KhokhaMood>("welcome");
    const [talking, setTalking] = useState(false);
    const [stageStatus, setStageStatus] = useState<KhokhaStageStatus>("loading");
    const [turn, setTurn] = useState({ angle: 0 }), [rotating, setRotating] = useState(false), [reference, setReference] = useState(false);
    useEffect(() => { if (!talking) return; const timer = setTimeout(() => setTalking(false), 6500); return () => clearTimeout(timer); }, [talking]);
    const current = states.find(state => state.mood === mood)!;
    return <div className="khokha-studio" dir="rtl">
        <header className="khokha-studio__header"><a href="/" aria-label="OralIQ"><Logo height={24} /></a><span>استوديو الشخصية <i /> ٠١</span><a href="/preview/khokha">تجربة الحوار <ArrowLeft size={16} /></a></header>
        <main className="khokha-studio__layout">
            <section className="khokha-studio__intro">
                <p className="khokha-studio__eyebrow"><span /> شوية طمأنينة… وشوية شقاوة.</p>
                <h1>أهلًا…<br />أنا <em>خوخة.</em></h1>
                <p className="khokha-studio__description">رفيقتك في الامتحان. بسأل، بسمع، وبفكّرك بلطف.<br />جرّب تعبيراتي ولفّني من كل ناحية.</p>
                <div className="khokha-studio__expressions" aria-label="تعبيرات خوخة">{states.map(state => <button key={state.mood} type="button" disabled={reference || stageStatus !== "ready"} aria-pressed={state.mood === mood} onClick={() => setMood(state.mood)}><state.icon size={17} /><span>{state.name}</span></button>)}</div>
                <div className="khokha-studio__quote" role="status" aria-live="polite"><span>خوخة بتقول</span><p>«{current.line}»</p></div>
                <button type="button" className="khokha-studio__speak" disabled={reference || stageStatus !== "ready"} aria-pressed={talking} onClick={() => setTalking(value => !value)}>{talking ? <Pause size={18} /> : <MessageCircle size={18} />}{talking ? "وقّف حركة الكلام" : "جرّب حركة الفم وهي بتتكلم"}<VolumeX size={15} /></button>
                <p className="khokha-studio__note">معاينة شكل وحركة بدون صوت أو تشغيل ميكروفون.</p>
            </section>
            <section className="khokha-studio__stage" aria-label="استوديو معاينة خوخة">
                <div className="khokha-studio__stage-top"><span role="status"><i />{reference ? "صورة مرجعية للخامة" : stageStatus === "ready" ? "مجسم ثلاثي الأبعاد · مباشر" : stageStatus === "error" ? "المجسم متوقف · محتاج إعادة تشغيل" : "بنجهّز المجسم…"}</span><div role="group" aria-label="طريقة العرض"><button type="button" aria-pressed={!reference} onClick={() => setReference(false)}>المجسم</button><button type="button" aria-pressed={reference} onClick={() => setReference(true)}>تصميم الخامة</button></div></div>
                {!reference ? <Khokha3DStage mood={mood} speaking={talking} turn={turn} autoRotate={rotating} onStatus={setStageStatus} /> : <div className="khokha-studio__reference"><img src={concept} alt="تصور بصري لخامة خوخة الناعمة؛ صورة مرجعية وليست المعاينة التفاعلية" /><span>مرجع بصري للخامة؛ المجسم التجريبي مبسّط.</span></div>}
                <div className="khokha-studio__orbit">
                    <span>{reference ? "الصورة مرجع بصري؛ ارجع للمجسم لتجربة الحركة." : "اسحب لتلفّها. قرّب بعجلة الماوس."}</span>
                    <div role="group" aria-label="اتجاه المجسم"><button type="button" disabled={reference || stageStatus !== "ready"} onClick={() => setTurn({ angle: 0 })}>قدّام</button><button type="button" disabled={reference || stageStatus !== "ready"} onClick={() => setTurn({ angle: 65 })}>الجنب</button><button type="button" disabled={reference || stageStatus !== "ready"} onClick={() => setTurn({ angle: 180 })}>ورا</button><button type="button" disabled={reference || stageStatus !== "ready"} aria-pressed={rotating} onClick={() => setRotating(value => !value)} aria-label="دوران تلقائي"><RotateCcw size={17} /></button></div>
                </div>
            </section>
        </main>
        <footer className="khokha-studio__footer"><p>عيون بتتحرك. رمشة طبيعية. تعبيرات لطيفة.<span> نسخة تصميم محلية؛ لم تُربط بالامتحان أو بأي API.</span></p><a href={model} download="khokha-v1.glb"><Download size={16} /> تحميل المجسم GLB</a></footer>
    </div>;
}
