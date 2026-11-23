import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useI18n } from "../../i18n";
import { cn } from "../../lib/utils";
import { advanceAttention, attentionKind, freshAttention, phaseReaction, type KhokhaMood, type KhokhaPhase, type KhokhaReaction } from "../../lib/khokha";
import { KhokhaRig } from "./KhokhaRig";
import "./Khokha.css";

export function KhokhaCharacter({ mood, speaking = false, className }: { mood: KhokhaMood; speaking?: boolean; className?: string }) {
    return <KhokhaRig mood={mood} speaking={speaking} className={cn("khokha-character", className)} />;
}

export function KhokhaBubble({ reaction, large = false }: { reaction: KhokhaReaction; large?: boolean }) {
    const { l } = useI18n();
    return <div className={cn("khokha-bubble", large && "khokha-bubble--large")}>
        <p className="text-xs font-extrabold tracking-wide text-ink-3">{l("خوخة", "Khokha")}</p>
        <p className={cn("mt-2 font-semibold leading-relaxed text-ink", large ? "text-xl sm:text-2xl" : "text-sm")}>{l(reaction.ar, reaction.en)}</p>
    </div>;
}

/** Passive companion: no camera/mic access, speech playback, API calls, grading or timer control. */
export function KhokhaCompanion({ phase, signal = null, coveredFace = false }: {
    phase: KhokhaPhase; signal?: string | null; coveredFace?: boolean;
}) {
    const { l } = useI18n();
    const [compact, setCompact] = useState(false);
    const [nudge, setNudge] = useState<KhokhaReaction | null>(null);
    const policy = useRef(freshAttention());
    const currentSignal = useRef(signal);
    useEffect(() => { currentSignal.current = signal; }, [signal]);
    useEffect(() => {
        policy.current = freshAttention();
        if (phase !== "recording") return;
        const timer = setInterval(() => {
            policy.current = advanceAttention(policy.current, attentionKind(currentSignal.current, coveredFace), performance.now());
            setNudge(policy.current.reaction);
        }, 250);
        return () => clearInterval(timer);
    }, [phase, coveredFace]);
    const reaction = phase === "recording" && nudge ? nudge : phaseReaction(phase, coveredFace);
    return <aside className={cn("khokha-companion", phase === "recording" && "khokha-companion--recording", compact && "khokha-companion--compact")} aria-label={l("خوخة، رفيقك في الامتحان", "Khokha, your exam companion")}>
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            <KhokhaCharacter mood={reaction.mood} className={compact ? "size-12" : "size-24 shrink-0 sm:size-28"} />
            {compact ? <span className="text-sm font-bold text-ink">{l("خوخة معاك", "Khokha is here")}</span> : <KhokhaBubble reaction={reaction} />}
        </div>
        <button type="button" onClick={() => setCompact(v => !v)} className="khokha-size-control"
            aria-expanded={!compact} aria-label={compact ? l("تكبير خوخة", "Expand Khokha") : l("تصغير خوخة", "Minimize Khokha")}>
            {compact ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />}
        </button>
    </aside>;
}
