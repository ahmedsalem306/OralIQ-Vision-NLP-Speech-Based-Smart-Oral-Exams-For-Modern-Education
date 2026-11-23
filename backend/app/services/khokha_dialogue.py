"""Classify short control turns. Ordinary answer words never trigger a finish mid-sentence."""
import re

def intent(text: str, *, require_name: bool = False) -> str:
    text = re.sub(r"[أإآ]", "ا", text.lower()).replace("ؤ", "و").replace("ئ", "ي").replace("ة", "ه").replace("ى", "ي")
    text = re.sub(r"[\u064b-\u065f\u0670ـ]", "", text)
    text = " ".join(re.sub(r"[^\w\s]", " ", text).split())
    name = r"(?:يا?\s*)?خو+\s*خه"
    addressed = bool(re.search(name, text))
    # Negation replies may interrupt the reminder without saying her name. Other
    # commands need her name during playback, so her own audio cannot resume/finish.
    playback_unaddressed = require_name and not addressed
    if re.fullmatch(name, text):
        return "call"
    text = re.sub(r"^(?:" + name + r")\s*|\s*(?:" + name + r")$", "", text).strip()
    filler = r"(?:انا|وربنا|والله|ولله|و?الله|خلاص|لا|بجد|اصلا|خالص)"
    denial = r"(?:[من](?:ا)?\s*غي?ش(?:ي)?ت(?:ش)?|مش\s+بغش|م(?:ا)?\s*كنتش\s+(?:بغش|ببص|ابص)|م(?:ا)?\s*بص(?:ي)?تش)"
    # An explicit request to continue takes priority over a preceding denial or
    # acknowledgement. Keep matching the entire turn so normal answers survive.
    prefix = r"(?:طيب|خلاص|ماشي|حاضر|تمام|انا|وربنا|والله|ولله|و?الله|لا|بجد|اصلا|خالص|" + denial + r")"
    resume = r"(?:انا\s+)?(?:عا(?:و|ي)ز(?:ه)?\s+|ممكن\s+)?(?:اكمل|نكمل|كمل(?:ي)?)(?:\s+(?:السوال|الاجابه|اجابتي))?"
    if (not playback_unaddressed and
            re.fullmatch(r"(?:" + prefix + r"\s+)*" + resume + r"(?:\s+خلاص)?", text)):
        return "resume"
    if re.fullmatch(r"(?:" + filler + r"\s+)*(?:" + denial + r")(?:\s+(?:" + filler + r"|" + denial + r"))*", text):
        return "denial"
    if re.fullmatch(r"(?:خلاص )?(?:انا )?مش هبص (?:بره |بعيد )?تاني(?: خلاص)?", text):
        return "promise"
    if re.fullmatch(r"(?:انا )?كنت ببص (?:للكاميرا|للكاميره|في? الكاميرا|علي الكاميرا|للسؤال|للسوال)", text):
        return "camera"
    if playback_unaddressed:
        return "answer"
    if re.fullmatch(r"(?:انا )?(?:جاهز|جاهزه|جهز(?:ي)? (?:السوال|السؤال)|ابدا(?:ي)?(?: الامتحان| السوال| السؤال)?)", text):
        return "ready"
    if re.fullmatch(r"(?:انا (?:كده )?)?(?:خلصت(?: الاجابه| اجابتي)?|انتهيت)(?: شكرا)?", text):
        return "finish"
    if re.fullmatch(r"(?:طيب )?(?:حاضر|ماشي|تمام)(?: خلاص)?", text):
        return "ack"
    return "answer"
