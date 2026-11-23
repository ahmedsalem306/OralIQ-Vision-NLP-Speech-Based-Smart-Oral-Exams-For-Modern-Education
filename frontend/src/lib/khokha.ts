/** Mascot reactions are presentation only. They never label cheating or change a grade. */
export type KhokhaMood = "welcome" | "asking" | "listening" | "reminder" | "grumpy" | "thanks";
export type KhokhaPhase = "loading" | "voice_required" | "accommodation_required" | "info" | "preview" | "recording" | "processing" | "done" | "failed";
export type AttentionKind = "away" | "framing" | "objects";
export type KhokhaReaction = { mood: KhokhaMood; ar: string; en: string };

export const KHOKHA_POSES: Record<KhokhaMood, string> = {
    welcome: "0% 0%", asking: "100% 0%", listening: "0% 50%",
    reminder: "100% 50%", grumpy: "0% 100%", thanks: "100% 100%",
};

export function phaseReaction(phase: KhokhaPhase, coveredFace = false): KhokhaReaction {
    switch (phase) {
        case "preview": return { mood: "welcome", ar: "جاهز يا بطل؟ ظبّط الكاميرا، ولما تكون مستعد نبدأ.", en: "Ready? Settle in, check your camera, and start when you're ready." };
        case "recording": return { mood: "listening", ar: "أنا معاك وبسمع إجابتك. فكّر بهدوء وكمّل.", en: "I'm here while you answer. Take a breath and keep going." };
        case "processing": return { mood: "asking", ar: "بنبعت إجابتك. خلّينا في الصفحة لحد ما توصل.", en: "Your answer is being sent. Stay here until it arrives." };
        case "done": return { mood: "thanks", ar: "إجابتك وصلت! النتيجة هتظهر حسب إعدادات المحاضر.", en: "Your answer arrived! Results follow your lecturer's release settings." };
        case "failed": return { mood: "reminder", ar: "التسليم محتاج محاولة تانية. اتبع الخطوات اللي قدامك.", en: "Submission needs another try. Follow the steps on screen." };
        case "accommodation_required": return { mood: "listening", ar: "نستنى موافقة المحاضر على طريقة التحقق المناسبة ليكي.", en: "Let's wait for your lecturer to approve the appropriate identity check." };
        case "voice_required": return { mood: "welcome", ar: coveredFace ? "نسجّل بصمة صوتك الأول، وبعدين نكمّل خطوات الامتحان." : "نجهّز هويتك الأول، وبعدين ندخل الامتحان سوا.", en: "Let's prepare your exam identity first, then continue together." };
        default: return { mood: "welcome", ar: "أنا خوخة، رفيقك في الامتحان. نمشي خطوة خطوة؟", en: "I'm Khokha, your exam companion. Let's take it one step at a time." };
    }
}

export function attentionKind(signal: string | null, coveredFace: boolean): AttentionKind | null {
    // Covered-face mode currently measures eye visibility, not gaze direction or full-face identity.
    if (coveredFace || !signal) return null;
    if (signal.startsWith("gaze_") || signal.startsWith("head_turn_")) return "away";
    if (signal === "no_face" || signal === "multiple_people") return "framing";
    if (signal === "phone_detected" || signal === "book_detected") return "objects";
    return null;
}

export type AttentionState = {
    kind: AttentionKind | null; since: number; seenAt: number;
    lastNudge: number; nudges: number[]; reaction: KhokhaReaction | null; until: number;
};
export const freshAttention = (): AttentionState => ({ kind: null, since: 0, seenAt: 0, lastNudge: -Infinity, nudges: [], reaction: null, until: 0 });

/** Require sustained observations; bridge short UI-popup gaps, cap nudges and recover calmly. */
export function advanceAttention(previous: AttentionState, signal: AttentionKind | null, now: number): AttentionState {
    const state: AttentionState = { ...previous, nudges: previous.nudges.filter(t => now - t < 75_000) };
    if (!Number.isFinite(now)) return previous;
    if (signal) {
        if (state.kind !== signal || now - state.seenAt > 900) {
            state.kind = signal;
            state.since = now;
        }
        state.seenAt = now;
        if (now - state.since >= 3_000 && now - state.lastNudge >= 20_000) {
            state.nudges.push(now);
            state.lastNudge = now;
            state.until = now + 5_000;
            const repeated = state.nudges.length >= 3;
            state.reaction = signal === "away"
                ? repeated
                    ? { mood: "grumpy", ar: "يا بطل، خلّينا هنا سوا! ارجع للشاشة وكمّل إجابتك.", en: "Hey, stay with me! Come back to the screen and keep answering." }
                    : { mood: "reminder", ar: "ارجعلي هنا على الشاشة يا بطل، وكمّل براحتك.", en: "Back to the screen, please. Keep going at your own pace." }
                : signal === "framing"
                    ? { mood: "reminder", ar: "ظبّط الكادر وخليك ظاهر لوحدك قدّام الكاميرا.", en: "Adjust the frame so only you are clearly in view." }
                    : { mood: "reminder", ar: "خلّينا نبعّد الورق والموبايل ونكمّل سوا.", en: "Let's put notes and phones away and continue." };
        }
    } else if (state.kind && now - state.seenAt > 900) {
        state.kind = null;
        state.since = 0;
        if (state.reaction && state.until > now && state.reaction.mood !== "thanks") {
            state.reaction = { mood: "thanks", ar: "كده تمام، كمّل وأنا معاك.", en: "That's it. Keep going, I'm here." };
            state.until = now + 2_500;
        }
    }
    if (now >= state.until) state.reaction = null;
    return state;
}
