export type KhokhaCommand = "ready" | "repeat" | "reassure" | "resume" | "unknown";
export function parseKhokhaCommand(text: string): KhokhaCommand {
    const normalized = text.trim().toLowerCase().replace(/[\u064B-\u065F\u0670ـ]/g, "")
        .replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/[؟?!.,،]/g, "");
    if (/^(جاهز|جاهزة|انا جاهز|انا جاهزة|يلا نبدا|ready)$/.test(normalized)) return "ready";
    if (/(اساليني|اسالني|اسالي|عيدي|عيد|repeat).*(تاني|ثاني|السوال|السؤال|question|again)|اساليني تاني/.test(normalized)) return "repeat";
    if (/(مغشتش|ما غشتش|مش بغش|انا مش بغش|مش غش)/.test(normalized)) return "reassure";
    if (/(نكمل|كملي|كمل|سجل الاجاب|اسجل الاجاب|resume)/.test(normalized)) return "resume";
    return "unknown";
}
