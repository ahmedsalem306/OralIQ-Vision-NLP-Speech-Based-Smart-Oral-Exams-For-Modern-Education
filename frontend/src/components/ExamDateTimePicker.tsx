import { useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useI18n } from "../i18n";

const pad = (value: number) => String(value).padStart(2, "0");
const dayValue = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** Explicit calendar and hour/minute selectors: no manual date entry needed. */
export default function ExamDateTimePicker({ id, label, value, onChange }: {
    id: string; label: string; value: string; onChange: (value: string) => void;
}) {
    const { l, lang } = useI18n();
    const [open, setOpen] = useState(false);
    const [date = "", time = "09:00"] = value.split("T");
    const [hour = "09", minute = "00"] = time.split(":");
    const [month, setMonth] = useState(() => {
        const initial = date ? new Date(`${date}T12:00`) : new Date();
        return new Date(initial.getFullYear(), initial.getMonth(), 1, 12);
    });
    const pick = (selected: Date) => { onChange(`${dayValue(selected)}T${hour}:${minute}`); setOpen(false); };
    const offset = (month.getDay() + 1) % 7;
    const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    const number = new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en");
    const weekday = ["السبت", "الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة"];
    const english = ["Sat", "Sun", "Mon", "Tue", "Wed", "Thu", "Fri"];
    return <fieldset className="min-w-0 rounded-xl border border-rule p-4" dir={lang === "ar" ? "rtl" : "ltr"}>
        <legend className="px-2 text-sm font-extrabold">{label}</legend>
        <button id={id} type="button" aria-expanded={open} aria-controls={`${id}-calendar`}
            className="flex w-full items-center justify-between gap-3 rounded-lg border border-rule bg-sheet px-3 py-2.5 text-start text-sm font-bold"
            onClick={() => {
                if (!open && date) { const chosen = new Date(`${date}T12:00`); setMonth(new Date(chosen.getFullYear(), chosen.getMonth(), 1, 12)); }
                setOpen(!open);
            }}>
            <span>{date ? new Date(`${date}T12:00`).toLocaleDateString(lang, { day: "numeric", month: "long", year: "numeric" }) : l("اختار التاريخ من التقويم", "Choose a date")}</span>
            <CalendarDays className="size-5 shrink-0 text-pen" aria-hidden />
        </button>
        {open && <div id={`${id}-calendar`} role="group" aria-label={l(`تقويم ${label}`, `${label} calendar`)} className="mt-3 rounded-lg border border-rule bg-sheet p-3">
            <div className="mb-3 flex items-center justify-between gap-2">
                <button type="button" className="rounded p-2 hover:bg-sheet-2" aria-label={l("الشهر السابق", "Previous month")} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1, 12))}><ChevronRight className="size-4" /></button>
                <span className="text-sm font-extrabold" aria-live="polite">{month.toLocaleDateString(lang, { month: "long", year: "numeric" })}</span>
                <button type="button" className="rounded p-2 hover:bg-sheet-2" aria-label={l("الشهر التالي", "Next month")} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1, 12))}><ChevronLeft className="size-4" /></button>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center">
                {weekday.map((day, index) => <span key={day} className="text-[10px] font-bold text-ink-2">{lang === "ar" ? day : english[index]}</span>)}
                {Array.from({ length: offset }, (_, index) => <span key={`empty-${index}`} />)}
                {Array.from({ length: count }, (_, index) => {
                    const selected = new Date(month.getFullYear(), month.getMonth(), index + 1, 12);
                    const current = dayValue(selected) === date;
                    return <button key={index} type="button" aria-pressed={current} aria-label={selected.toLocaleDateString(lang, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
                        className={`rounded-md py-2 text-sm font-bold ${current ? "bg-pen text-white" : "hover:bg-pen-wash"}`} onClick={() => pick(selected)}>{number.format(index + 1)}</button>;
                })}
            </div>
            <button type="button" className="mt-2 text-sm font-bold text-pen underline" onClick={() => pick(new Date())}>{l("اختار النهاردة", "Choose today")}</button>
        </div>}
        <div className="mt-3 grid grid-cols-2 gap-3">
            <label className="text-xs font-bold text-ink-2" htmlFor={`${id}-hour`}>{l("الساعة (٢٤ ساعة)", "Hour (24-hour)")}
                <select id={`${id}-hour`} value={hour} className="mt-1 block w-full rounded-lg border border-rule bg-sheet px-3 py-2 text-base text-ink" dir="ltr"
                    onChange={event => onChange(`${date || dayValue(new Date())}T${event.target.value}:${minute}`)}>
                    {Array.from({ length: 24 }, (_, value) => <option key={value} value={pad(value)}>{pad(value)}</option>)}
                </select>
            </label>
            <label className="text-xs font-bold text-ink-2" htmlFor={`${id}-minute`}>{l("الدقيقة", "Minute")}
                <select id={`${id}-minute`} value={minute} className="mt-1 block w-full rounded-lg border border-rule bg-sheet px-3 py-2 text-base text-ink" dir="ltr"
                    onChange={event => onChange(`${date || dayValue(new Date())}T${hour}:${event.target.value}`)}>
                    {Array.from({ length: 60 }, (_, value) => <option key={value} value={pad(value)}>{pad(value)}</option>)}
                </select>
            </label>
        </div>
        {date && <button type="button" className="mt-2 text-xs font-bold text-ink-2 underline" onClick={() => { onChange(""); setOpen(false); }}>{l("امسح الموعد", "Clear date and time")}</button>}
    </fieldset>;
}
