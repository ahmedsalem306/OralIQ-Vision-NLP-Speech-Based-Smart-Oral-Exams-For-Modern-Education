import { useState } from "react";
import api from "../lib/api";
import { getApiErrorMessage } from "../lib/apiErrors";
import { parseServerDate } from "../lib/format";
import { useI18n } from "../i18n";
import type { Question } from "../lib/types";
import { Button } from "./ui/button";
import ExamDateTimePicker from "./ExamDateTimePicker";
import { Alert, Modal } from "./ui/feedback";

function localInput(value?: string | null) {
    const date = parseServerDate(value ?? null);
    if (!date) return "";
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
    return local.toISOString().slice(0, 16);
}

export default function ExamScheduleModal({ token, question, onClose, onSaved }: {
    token: string;
    question: Question;
    onClose: () => void;
    onSaved: (window: { opens_at: string | null; closes_at: string | null }) => Promise<void>;
}) {
    const { l } = useI18n();
    const [opens, setOpens] = useState(() => localInput(question.opens_at));
    const [closes, setCloses] = useState(() => localInput(question.closes_at));
    const [scheduled, setScheduled] = useState(() => !!(question.opens_at || question.closes_at));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

    async function save() {
        setError("");
        if (scheduled && !opens && !closes) {
            setError(l("اختار موعد فتح أو قفل، أو اختار متاح بدون موعد.", "Choose a date or select availability without a schedule.")); return;
        }
        if (scheduled && opens && closes && new Date(closes) <= new Date(opens)) {
            setError(l("وقت القفل لازم يكون بعد وقت الفتح.", "Closing time must be after opening time."));
            return;
        }
        setBusy(true);
        try {
            const { data } = await api.put(`/questions/exams/${token}/schedule`, {
                opens_at: scheduled && opens ? new Date(opens).toISOString() : null,
                closes_at: scheduled && closes ? new Date(closes).toISOString() : null,
            });
            await onSaved(data);
            onClose();
        } catch (err) {
            setError(getApiErrorMessage(err, l("تعذّر حفظ مواعيد الامتحان.", "Couldn't save the exam schedule.")));
        } finally {
            setBusy(false);
        }
    }

    return <Modal open onClose={() => { if (!busy) onClose(); }}
        title={l("صلاحية رابط الامتحان", "Exam link availability")}
        description={l("حدد موعد الفتح والقفل قبل مشاركة الرابط. الطالب اللي بدأ قبل القفل يكمّل مدته.",
            "Set the opening and closing times before sharing. Students who start before closing can finish their allotted time.")}
        footer={<Button onClick={save} disabled={busy}>{busy ? l("جاري الحفظ…", "Saving…") : l("حفظ ونسخ الرابط", "Save and copy link")}</Button>}>
        <div className="space-y-5">
            {error && <Alert tone="error">{error}</Alert>}
            <p className="text-sm text-ink-2">{l("المواعيد بتوقيت جهازك:", "Times use your device timezone:")} <strong dir="ltr">{timezone}</strong></p>
            <div className="space-y-3 rounded-xl bg-sheet-2 p-4" role="radiogroup" aria-label={l("مواعيد إتاحة الرابط", "Link availability")}>
                <label className="flex cursor-pointer items-center gap-2 text-sm font-bold"><input type="radio" name="exam-schedule" checked={!scheduled} onChange={() => setScheduled(false)} />{l("متاح الآن بدون موعد قفل", "Available now, no closing time")}</label>
                <label className="flex cursor-pointer items-center gap-2 text-sm font-bold"><input type="radio" name="exam-schedule" checked={scheduled} onChange={() => setScheduled(true)} />{l("حدد التاريخ والساعة: من — إلى", "Choose date and time: from — until")}</label>
            </div>
            {scheduled && <>
                <ExamDateTimePicker id="exam-opens" label={l("من — موعد الفتح (اختياري)", "From — opening (optional)")} value={opens} onChange={setOpens} />
                <ExamDateTimePicker id="exam-closes" label={l("إلى — موعد القفل (اختياري)", "Until — closing (optional)")} value={closes} onChange={setCloses} />
            </>}
            <p className="text-sm text-ink-2">{l("الطالب يفتح الرابط بحسابه مرة، فيتحفظ ضمن امتحاناته. اختيار بدون موعد لا يمنع ظهور الامتحان.", "Students open the link once while signed in to save it in their exams. An unscheduled link remains available.")}</p>
        </div>
    </Modal>;
}
