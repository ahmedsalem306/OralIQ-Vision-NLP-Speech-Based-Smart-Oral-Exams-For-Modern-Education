import { Link } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import { useI18n } from "../i18n";

export function ExamPrivacyNotice({ compact = false, khokhaEnabled = true }: { compact?: boolean; khokhaEnabled?: boolean }) {
    const { l } = useI18n();
    const content = <>        <p className="mt-2">{l(
            "حفاظًا على خصوصية جميع الطلاب والطالبات، لا نسجّل أو نحفظ فيديو للامتحان. الكاميرا تعمل للتحقق أثناء الامتحان، وتُرسل لقطات ثابتة للتحقق من الهوية دون حفظها كسجل صور. إجابتك الصوتية تُسجّل وتُرسل للتصحيح، ثم تُحذف من طابور المعالجة بعد نجاحه؛ وقد تُحتفظ مؤقتًا عند فشل التصحيح لإعادة المحاولة.",
            "To protect every student's privacy, exam video is not recorded or stored. The camera is used for checks during the exam; still frames are sent for identity verification without a retained photo gallery. Your audio answer is recorded and sent for grading, then removed from the processing queue after success; failed grading may retain it temporarily for retry.",
        )}</p>
        <p className="mt-2">{khokhaEnabled ? l(
            "نرسل صوت الإجابة إلى خدمة خارجية لتفريغه، ومقاطع قصيرة أثناء الامتحان لفهم أوامر خوخة. نرسل صوت الإجابة دون إرفاق بيانات الحساب أو قوالب البصمات أو لقطات الكاميرا. التصحيح ومقارنة بصمة الصوت يجريان على خادم OralIQ.",
            "An external service transcribes spoken exam answers and short clips for voice commands. We send the answer audio without attaching account details, biometric templates or camera frames. Grading and voice comparison run on the OralIQ server.",
        ) : l(
            "نرسل صوت الإجابة إلى خدمة خارجية لتفريغه فقط، دون إرفاق بيانات الحساب أو قوالب البصمات أو لقطات الكاميرا. التصحيح ومقارنة بصمة الصوت يجريان على خادم OralIQ.",
            "An external service transcribes the answer audio only, without account details, biometric templates or camera frames. Grading and voice comparison run on the OralIQ server.",
        )}</p>
        <Link to="/privacy-policy" target="_blank" rel="noopener noreferrer" className="mt-2 inline-block font-semibold text-pen underline underline-offset-4">{l("تفاصيل الخصوصية والاحتفاظ بالبيانات", "Privacy and data retention details")}</Link>
</>;
    const heading = <span className="flex items-center gap-2 font-semibold"><ShieldCheck className="size-4 shrink-0" aria-hidden />{l("خصوصية الكاميرا والصوت", "Camera and audio privacy")}</span>;
    if (compact) return <aside className="rounded-xl border border-rule bg-sheet-2 px-3 py-2 text-start text-xs leading-relaxed text-ink-2" aria-label={l("خصوصية الكاميرا والصوت", "Camera and audio privacy")}>
        <details>
            <summary className="flex cursor-pointer items-center justify-between gap-3">{heading}<span className="shrink-0 text-pen underline">{l("التفاصيل", "Details")}</span></summary>
            <div className="mt-2 border-t border-rule pt-1 text-sm">{content}</div>
        </details>
        <p className="mt-1">{l("صوتك بيتسجّل للتصحيح، والكاميرا للتحقق أثناء الامتحان.", "Your voice is recorded for grading and the camera is used for exam checks.")}</p>
    </aside>;
    return <aside className="rounded-2xl border border-rule bg-sheet-2 p-4 text-start text-sm leading-relaxed text-ink-2" aria-label={l("خصوصية الكاميرا والصوت", "Camera and audio privacy")}>
        {heading}{content}
    </aside>;
}
