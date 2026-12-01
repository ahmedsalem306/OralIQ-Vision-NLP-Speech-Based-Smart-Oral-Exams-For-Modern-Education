import { useState, useRef, useEffect, useCallback } from "react";

import { useNavigate, useLocation } from "react-router-dom";

import { AlertCircle, Camera, Eye, Lightbulb, Mic, PhoneOff, ScanFace, Square, Volume2, Wifi } from "lucide-react";

import { PeachVideo, availableClip, type PeachCue } from "../components/exam/PeachVideo";
import { ExamMicrophone, type CaptureMode, type Intent } from "../lib/examMicrophone";
import { AnswerGate } from "../lib/answerGate";
import { GazeHold } from "../lib/gazeHold";
import Logo, { LogoMark } from "../components/Logo";

import LanguageToggle, { ThemeToggle } from "../components/LanguageToggle";

import VoiceEnrollmentModal from "../components/VoiceEnrollmentModal";
import { ExamPrivacyNotice } from "../components/ExamPrivacyNotice";
import { EyeVisibilityMonitor } from "../components/exam/EyeVisibilityMonitor";

import { PageLoader } from "../components/PageLoader";

import { LiveWaveform } from "../components/exam/LiveWaveform";

import { BreathingCoach } from "../components/exam/BreathingCoach";

import { Button } from "../components/ui/button";

import { Field, Input } from "../components/ui/input";

import { Panel } from "../components/ui/panel";

import { Alert } from "../components/ui/feedback";

import { Badge } from "../components/ui/badge";

import { ScoreMark } from "../components/ui/score-mark";

import { encouragementOf, studentGradeOf } from "../lib/grades";

import { countOf, NOUNS } from "../lib/format";

import { usePageTitle } from "../lib/usePageTitle";

import { useFieldErrors } from "../lib/useFieldErrors";

import { getApiErrorMessage } from "../lib/apiErrors";

import { DrawnCheck } from "../components/motion";

import { cn } from "../lib/utils";



import api from "../lib/api";

import { useI18n } from "../i18n";

import { buildFaceVerifyForm } from "../lib/faceBiometrics";



// ─── Types ────────────────────────────────────────────────────────────────────



type Phase = "loading" | "voice_required" | "accommodation_required" | "info" | "preview" | "recording" | "processing" | "done" | "failed";



/** A fresh id for one recording. randomUUID is missing on older Safari and Chrome, hence the fallback. */

function newSubmissionKey(): string {

    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();

    const bytes = new Uint8Array(16);

    crypto.getRandomValues(bytes);

    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

}



interface ExamQuestion {
    khokha_enabled: boolean;

    id: number;

    text: string;

    exam_id: number | null;

    timeLimit: number;

    model_answer?: string;

}



interface ExamResult {

    transcript: string;

    nlp_score: number;

    speech_score: number;

    facial_score: number | null;

    overall_score: number;

}



type GradingStatus = "queued" | "processing" | "completed" | "failed";

/** Where the grading of the answer just sent stands (graded by a worker, not by the submit request). */
interface GradingInfo {
    submissionId: number;
    status: GradingStatus;
    queueAhead: number | null;
    attempts: number;
    unreachable: boolean;
}

/** The answer waiting for its grade, remembered so a reload or a dropped connection can pick it up again. */
const PENDING_GRADING_KEY = "oraliq.pendingGrading";

interface PendingGrading {
    endedExam?: boolean;
    examToken: string;
    questionId: number;
    submissionId: number;
    submissionKey: string;
}

const readPendingGrading = (): PendingGrading | null => {
    try { return JSON.parse(localStorage.getItem(PENDING_GRADING_KEY) || "null"); } catch { return null; }
};

const resultOf = (d: any): ExamResult => ({
    transcript: d.transcript || "",
    nlp_score: d.nlp_score ?? 0,
    speech_score: d.speech_score ?? 0,
    // null = integrity not measured by the server: shown as "—", never as 100.
    facial_score: d.facial_score ?? null,
    overall_score: d.overall_score ?? 0,
});



// ─── Component ────────────────────────────────────────────────────────────────



export default function ExamRoom() {
    const location = useLocation();
    const [legacyToken] = useState(() => localStorage.getItem("pendingExamToken") || readPendingGrading()?.examToken || "");
    const token = new URLSearchParams(location.search).get("token") || legacyToken;
    return <ExamRoomSession key={token} examToken={token} />;
}

function ExamRoomSession({ examToken }: { examToken: string }) {

    const { t, l, lang } = useI18n();

    const navigate = useNavigate();

    // The invite token is cleared once the last answer is in; an answer still being graded keeps
    // its own copy so a reload can return to it.




    // ── UI state ──────────────────────────────────────────────────────────────

    const [phase, setPhase] = useState<Phase>("loading");

    const [guideAccepted, setGuideAccepted] = useState(false);
    const [admissionBlock, setAdmissionBlock] = useState<{ attempts_used: number; max_attempts: number; submission_id?: number; question_id?: number; reason: string } | null>(null);

    const [question, setQuestion] = useState<ExamQuestion | null>(null);

    const [allQuestions, setAllQuestions] = useState<ExamQuestion[]>([]);

    const [currentQIndex, setCurrentQIndex] = useState(0);

    const [studentName, setStudentName] = useState("");

    const [studentId, setStudentId] = useState("");

    const [errorMsg, setErrorMsg] = useState("");

    // Check-in step: name and student number, each with its own message

    const detailsRef = useRef<HTMLDivElement>(null);

    const { errors: detailErrors, validate: checkDetails, clear: clearDetail } = useFieldErrors();

    const [timeLeft, setTimeLeft] = useState(120);

    const [result, setResult] = useState<ExamResult | null>(null);

    const [grading, setGrading] = useState<GradingInfo | null>(null);

    // The last recording, kept so a failed upload can be sent again under the same submission key.
    const lastBlobRef = useRef<Blob | null>(null);

    const [canResend, setCanResend] = useState(false);



    const [stream, setStream] = useState<MediaStream | null>(null);



    // ── Stable refs ───────────────────────────────────────────────────────────

    const videoRef = useRef<HTMLVideoElement>(null);

    const canvasRef = useRef<HTMLCanvasElement>(null);

    const recorderRef = useRef<MediaRecorder | null>(null);
    const admissionPendingRef = useRef(false);
    const [admittingExam, setAdmittingExam] = useState(false);

    const mic = useRef<ExamMicrophone | null>(null);
    const finishAll = useRef(false);
    const stopping = useRef(false);
    const finishVoice = useRef<() => void>(() => {});
    const startVoice = useRef<() => void>(() => {});
    const commandHandler = useRef<(intent: Intent, sourceMode: CaptureMode) => void>(() => {});
    const answerGate = useRef(new AnswerGate());
    const sittingIdRef = useRef(0);
    const warnedDirection = useRef("");
    const microphoneOpening = useRef<Promise<void> | null>(null);
    const [cue, setCue] = useState<PeachCue>({ clip: "welcome", serial: 0 });
    const mode = useRef<"answer" | "side" | "avatar">("answer");
    const [paused, setPaused] = useState(false);
    const [voiceHint, setVoiceHint] = useState("");
    const camera = useRef({ centered: false, since: 0, warned: 0, last: 0 });
    const playCue = (clip: string) => setCue(old => ({ clip, serial: old.serial + 1 }));
    function setCapture(next: "answer" | "side" | "avatar") {
        if (next === "answer" && answerGate.current.blocked) return;
        mode.current = next;
        mic.current?.setMode(next);
        const rec = recorderRef.current;
        if (next === "answer" && rec?.state === "paused") rec.resume();
        if (next !== "answer" && rec?.state === "recording") rec.pause();
        setPaused(next !== "answer");
    }
    function warn(direction: string) {
        if (!question?.khokha_enabled) return;
        const state = camera.current;
        if (stopping.current || mode.current === "avatar" || warnedDirection.current === direction || performance.now() - state.last < 2500) return;
        warnedDirection.current = direction;
        answerGate.current.hold();
        state.warned++;
        state.last = performance.now();
        setCapture("avatar");
        playCue(availableClip(state.warned === 1 ? "attention_warning" : "attention_warning_repeat", "attention_warning"));
    }
    function front() {
        if (!question?.khokha_enabled) return;
        if (stopping.current || mode.current !== "side") return;
        if (!answerGate.current.resume(true, false)) return;
        setCapture("answer");
        playCue("listening");
    }
    function voiceCommand(intent: Intent, sourceMode: CaptureMode) {
        if (phaseRef.current === "preview") {
            if (intent === "ready") startVoice.current();
            if (intent === "call") { setCapture("side"); playCue("waiting"); setVoiceHint(l("قول «جاهز» لبدء الامتحان. لو فيه رسالة خطأ، لازم تتحل الأول.", "Say ready to start. Any admission error must be resolved first.")); }
            return;
        }
        if (stopping.current || phaseRef.current !== "recording") return;
        // Ignore responses to an older turn that arrive while a newer clip plays.
        if (mode.current === "avatar" && sourceMode !== "answer") return;
        if (intent === "finish") { finishVoice.current(); return; }
        if (intent === "answer") return;
        if (intent === "ready" && mode.current === "answer") return;
        if (intent === "resume") {
            if (sourceMode === "answer" || !answerGate.current.blocked) return;
            answerGate.current.requestResume();
        } else {
            answerGate.current.hold();
        }
        setCapture("avatar");
        const variant = intent === "resume" || intent === "ready" || intent === "call" ? "resume_answer_alt"
            : { denial: "reply_denial", camera: "reply_camera", promise: "reply_promise", ack: "resume_answer_alt" }[intent];
        playCue(availableClip(variant, "resume_answer"));
    }
    function clipEnded() {
        if (phaseRef.current === "preview") { setCapture("side"); playCue("waiting"); return; }
        if (phaseRef.current !== "recording" || stopping.current || mode.current !== "avatar") return;
        setCapture("side");
        playCue("awaiting_acknowledgment");
        front();
    }
    commandHandler.current = voiceCommand;
    async function prepareMicrophone(source: MediaStream) {
        if (mic.current?.ready) return;
        mic.current?.dispose();
        mic.current = null;
        if (microphoneOpening.current) return microphoneOpening.current;
        const opening = (async () => {
            const capture = new ExamMicrophone(async (audio, captureMode) => {
                const form = new FormData();
                form.append("audio", audio, "turn.wav");
                form.append("mode", captureMode);
                const route = sittingIdRef.current
                    ? `/exams/sittings/${sittingIdRef.current}/dialogue`
                    : `/exams/preview-dialogue/${encodeURIComponent(examToken)}`;
                const pauseEpoch = answerGate.current.epoch;
                const { data } = await api.post(route, form, { timeout: 12000 });
                if (data.intent === "resume" && pauseEpoch !== answerGate.current.epoch) return "answer";
                return data.intent;
            }, (intent, sourceMode) => commandHandler.current(intent, sourceMode), () => setVoiceHint(l("خوخة ما سمعتش بوضوح. كرّر الجملة بعد ما تخلص كلامها؛ لو الإجابة متوقفة قول «عاوز أكمل السؤال».", "Repeat after Khokha finishes speaking. If paused, say I want to continue the question.")));
            capture.setMode("avatar");
            try { await capture.open(source); mic.current = capture; }
            catch {
                capture.dispose();
                setVoiceHint(l("تعذّر تشغيل ميكروفون خوخة. مش هنبدأ الامتحان قبل ما يشتغل؛ اضغط البداية لإعادة المحاولة.", "Khokha microphone is unavailable. The exam will not start until it works; press Start to retry."));
            }
        })();
        microphoneOpening.current = opening;
        await opening;
        microphoneOpening.current = null;
    }
    const chunksRef = useRef<Blob[]>([]);

    const startedAtRef = useRef("");

    // The server-timed sitting (access-check): when it ends, in this device's clock. A reload gets
    // the same deadline back from the server, so the time left never resets.
    const sessionDeadlineRef = useRef<number | null>(null);
    const sessionSecondsLeft = () =>
        sessionDeadlineRef.current == null ? Infinity : Math.max(0, Math.floor((sessionDeadlineRef.current - Date.now()) / 1000));

    // One id per recording, sent with every attempt to submit it. Grading can outlast the request

    // timeout below, so without it a retry of a submission that actually succeeded would be graded

    // again and the lecturer would see the same answer twice.

    const submissionKeyRef = useRef("");

    const phaseRef = useRef<Phase>("loading");



    // anti-cheat (exact names from original OralIQ repo)

    const antiCheatAlertsRef = useRef<Record<string, number>>({});

    const lastFrameTimeRef = useRef<number>(performance.now());

    const lastAlertTimeRef = useRef<number>(0);

    const lastAlertTypeRef = useRef<string>("");

    const alertSequenceRef = useRef(0);

    const detectionGenRef = useRef(0);

    const faceMeshWarmRef = useRef<any>(null);

    const faceMeshWarmPromiseRef = useRef<Promise<void> | null>(null);

    const objectDetectorRef = useRef<any>(null);

    const faceScoresRef = useRef<number[]>([]);

    const hasServerFaceRef = useRef(false);
    const [coveredFace,setCoveredFace] = useState(false);



    // live alert popup (single string, 4s throttle — same as original)

    const [liveAlert, setLiveAlert] = useState<string | null>(null);

    /** A calm nudge, not an accusation: say what to do, not what went wrong. */

    const alertText = (type: string) => {

        switch (type) {

            case "no_face": return l("خلّي وشك ظاهر في الكاميرا", "Keep your face in the camera");

            case "multiple_people": return l("لازم تكون لوحدك في الكادر", "Only you should be in view");

            case "phone_detected": return l("بعّد الموبايل عن الكاميرا", "Put the phone out of view");

            case "book_detected": return l("بعّد الورق والكتب", "Put notes and books away");

            case "face_mismatch": return l("الوش مش مطابق للي متسجّل", "Face doesn't match your registration");

            default: return l("رجّع عينك للشاشة", "Eyes back on the screen");

        }

    };

    const [showEnroll, setShowEnroll] = useState(false);

    usePageTitle(l("الامتحان", "Exam"));



    // Remaining pending assignments

    const [remainingExams, setRemainingExams] = useState<{ exam_token: string; question_text: string }[]>([]);



    // keep phaseRef in sync

    useEffect(() => { phaseRef.current = phase; }, [phase]);



    // ── Move on to the next assigned exam (if any) ───────────────────────────

    const goToNextExam = useCallback(async () => {

        try {

            const { data } = await api.get("/exams/my-assignments");

            const remaining = (data || []).filter((a: any) => a.exam_token && a.exam_token !== examToken);

            if (remaining.length === 0) {

                navigate("/dashboard");

                return;

            }

            const next = remaining[0];

            localStorage.setItem("pendingExamToken", next.exam_token);

            // Hard reload so state resets cleanly

            window.location.assign(`/exam/start?token=${encodeURIComponent(next.exam_token)}`);

        } catch {

            navigate("/dashboard");

        }

    }, [examToken, navigate]);



    // ── Grading status of the answer just sent ───────────────────────────────
    const applyGradingStatus = (d: any) => {
        const status = (d?.grading_status || "queued") as GradingStatus;
        setGrading({
            submissionId: d.id,
            status,
            queueAhead: d.queue_ahead ?? null,
            attempts: d.attempts ?? 0,
            unreachable: false,
        });
        // Shown only when the server released it (immediate exam, or results published). Otherwise
        // the server sends no grade at all, and the screen says it is waiting for the lecturer.
        setResult(status === "completed" && d?.result_visible === true ? resultOf(d) : null);
    };

    const forgetPendingGrading = () => localStorage.removeItem(PENDING_GRADING_KEY);

    // Poll until the worker has finished (or given up on) this answer. A failed poll is not an
    // error for the student: the answer is already stored, so keep asking, a little slower.
    const gradingSubmissionId = grading?.submissionId;
    const gradingStatus = grading?.status;
    const gradingUnreachable = grading?.unreachable;
    const [pollTick, setPollTick] = useState(0);
    const [sessionLost, setSessionLost] = useState(false);
    useEffect(() => {
        if (phase !== "done" || !gradingSubmissionId || sessionLost) return;
        if (gradingStatus === "completed" || gradingStatus === "failed") return;
        let cancelled = false;
        const id = setTimeout(async () => {
            try {
                const { data } = await api.get(`/exams/submissions/${gradingSubmissionId}/grading`);
                if (!cancelled) applyGradingStatus(data);
            } catch (e: any) {
                if (cancelled) return;
                const st = e?.response?.status;
                if (st === 401 || st === 403) {
                    // The answer is stored; only following its grade here needs a new sign-in.
                    setSessionLost(true);
                    return;
                }
                setGrading((g) => g && { ...g, unreachable: true });
            }
            if (!cancelled) setPollTick((n) => n + 1);
        }, gradingUnreachable ? 6000 : 3000);
        return () => { cancelled = true; clearTimeout(id); };
    }, [phase, gradingSubmissionId, gradingStatus, gradingUnreachable, pollTick, sessionLost]);



    // ── Connect stream to video element whenever stream changes ───────────────

    useEffect(() => {

        if (stream && videoRef.current) {

            videoRef.current.srcObject = stream;

            videoRef.current.play().catch(() => {});

        }

    }, [stream, phase]);



    // ── Auth + question load ──────────────────────────────────────────────────

    useEffect(() => {

        const token = localStorage.getItem("token");
        const returnUrl = `/exam/start?token=${encodeURIComponent(examToken)}`;
        if (examToken) localStorage.setItem("pendingExamToken", examToken);

        if (!token) { navigate(`/login?redirect=${encodeURIComponent(returnUrl)}`); return; }



        const buildQ = (q: any): ExamQuestion => ({
            khokha_enabled: q.khokha_enabled !== false,

            id: q.id,

            text: q.text,

            exam_id: q.exam_id ?? null,

            timeLimit: (q.duration_minutes || 2) * 60,

            model_answer: q.model_answer || "",

        });



        const loadExam = async () => {

            try {

                const res = await api.get("/users/me");

                setStudentName(res.data.full_name || "");
                if (res.data.role === "student" && examToken) {
                    await api.post(`/exams/invitations/${encodeURIComponent(examToken)}/accept`);
                }



                api.get("/exams/my-assignments")

                    .then(r => setRemainingExams(

                        (r.data || []).map((a: any) => ({

                            exam_token: a.exam_token,

                            question_text: a.question_text || "",

                        })).filter((a: any) => a.exam_token)

                    ))

                    .catch(() => {});



                // Only students taking exams require voice and face biometric enrollment.
                // Doctors/lecturers previewing or testing their questions bypass biometric gating.
                const isStudent = res.data?.role === "student";

                if (isStudent) {
                    try {
                        const vr = await api.get("/voice/status");
                        if (!vr.data.biometrics_complete) {
                            setPhase("voice_required");
                            return;
                        }
                        const covered = vr.data.identity_mode === "covered";
                        setCoveredFace(covered);
                        hasServerFaceRef.current = !covered && !!vr.data.has_faceprint;
                        if (covered && examToken) {
                            const approval = await api.post(`/accommodations/requests/${encodeURIComponent(examToken)}`);
                            if (approval.data.status !== "approved") {
                                setPhase("accommodation_required");
                                return;
                            }
                        }
                    } catch {
                        setPhase("voice_required");
                        return;
                    }
                }



                if (!examToken) {

                    setErrorMsg(t("exam.noQuestion"));

                    setPhase("info");

                    return;

                }



                let loaded: ExamQuestion[] = [];

                try {

                    const { data: groupData } = await api.get(`/questions/by-group/${examToken}`).catch(() => ({ data: null }));

                    if (groupData && Array.isArray(groupData) && groupData.length > 0) {

                        const built = groupData.map(buildQ);

                        loaded = built;

                        setAllQuestions(built);

                        setQuestion(built[0]);

                        setCurrentQIndex(0);

                    } else {

                        const { data } = await api.get(`/questions/by-token/${examToken}`);

                        const built = buildQ(data);

                        loaded = [built];

                        setAllQuestions([built]);

                        setQuestion(built);

                        setCurrentQIndex(0);

                    }

                } catch {

                    setErrorMsg(t("exam.noQuestion"));

                }

                // Back after a reload or a dropped connection while an answer was being graded:
                // show that answer's grading again instead of starting the exam over.
                const pending = readPendingGrading();
                if (pending && pending.examToken === examToken) {
                    const idx = loaded.findIndex((q) => q.id === pending.questionId);
                    try {
                        const { data } = await api.get(`/exams/submissions/${pending.submissionId}/grading`);
                        if (idx >= 0) {
                            finishAll.current = !!pending.endedExam;
                            submissionKeyRef.current = pending.submissionKey;
                            setCurrentQIndex(idx);
                            setQuestion(loaded[idx]);
                            applyGradingStatus(data);
                            setPhase("done");
                            return;
                        }
                    } catch (e: any) {
                        if (e?.response?.status === 404) localStorage.removeItem(PENDING_GRADING_KEY);
                    }
                }



                if (loaded.length && isStudent) {
                    const { data } = await api.get(`/exams/eligibility/${encodeURIComponent(examToken)}`);
                    if (!data.allowed) setAdmissionBlock(data);
                }

                // Viewing instructions or camera preview never starts the paid,
                // two-minute sitting. Admission happens on Start answering.

                setPhase("info");

            } catch (err: any) {

                const status = err?.response?.status;

                if (status === 401 || status === 403) {

                    localStorage.removeItem("token");

                    navigate(`/login?redirect=${encodeURIComponent(returnUrl)}`, { replace: true });

                    return;

                }

                setErrorMsg(t("exam.noQuestion"));

                setPhase("info");

            }

        };



        loadExam();

    }, []);



    // Preload FaceMesh WASM while student is on the info screen — landmarks ready instantly

    const warmFaceMesh = useCallback(async () => {

        if (faceMeshWarmRef.current) return;

        const { FaceMesh } = await import("@mediapipe/face_mesh");

        const fm = new FaceMesh({

            locateFile: (file: string) =>

                `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${file}`,

        });

        fm.setOptions({

            maxNumFaces: 1,

            refineLandmarks: true,

            minDetectionConfidence: 0.5,

            minTrackingConfidence: 0.5,

        });

        const warm = document.createElement("canvas");

        warm.width = 64;

        warm.height = 64;

        warm.getContext("2d")?.fillRect(0, 0, 64, 64);

        await fm.send({ image: warm });

        faceMeshWarmRef.current = fm;

    }, []);



    useEffect(() => {

        if (!faceMeshWarmPromiseRef.current) {

            faceMeshWarmPromiseRef.current = warmFaceMesh().catch(() => {

                faceMeshWarmPromiseRef.current = null;

            });

        }

    }, [warmFaceMesh]);



    // ── Timer (recording only) ────────────────────────────────────────────────

    useEffect(() => {

        if (phase !== "recording" || timeLeft <= 0) return;

        const id = setInterval(() => {

            setTimeLeft(p => {

                if (p <= 1) { forceStop(); return 0; }

                return p - 1;

            });

        }, 1000);

        return () => clearInterval(id);

    }, [phase, timeLeft]);



    // A question's own time, but never past the end of the server-timed sitting.
    useEffect(() => { if (question) setTimeLeft(Math.min(question.timeLimit, sessionSecondsLeft())); }, [question]);



    // ── accumulateDistraction: exact copy from original OralIQ repo ─────────

    const accumulateDistraction = (type: string, dt: number) => {

        antiCheatAlertsRef.current[type] = (antiCheatAlertsRef.current[type] || 0) + dt;

        const now = Date.now();

        // Show a new direction immediately; throttle only repeats of the same alert.

        if (type !== lastAlertTypeRef.current || now - lastAlertTimeRef.current > 1500) {

            // Store the kind of alert; the wording is chosen at render time (see alertText).

            setLiveAlert(type);

            lastAlertTimeRef.current = now;

            lastAlertTypeRef.current = type;

            const sequence = ++alertSequenceRef.current;

            setTimeout(() => {

                if (alertSequenceRef.current === sequence) setLiveAlert(null);

            }, 1000);

        }

    };



    const initFaceMesh = async () => {

        const gen = ++detectionGenRef.current;



        // Use pre-warmed instance if available (WASM already loaded)

        try {

            if (faceMeshWarmPromiseRef.current) await faceMeshWarmPromiseRef.current;

        } catch { /* fall through to fresh create */ }



        const procCanvas = document.createElement("canvas");

        procCanvas.width  = 640;

        procCanvas.height = 480;

        const procCtx = procCanvas.getContext("2d")!;



        // Real-time local gaze. MediaPipe runs every frame; server polling is too

        // delayed for pupil movement and can report a stale direction.

        const SMOOTH_N = 3;

        const bufHH: number[] = [], bufHV: number[] = [];

        const bufPH: number[] = [], bufPV: number[] = [], bufEyeV: number[] = [];

        const gazeCenter = { samples: 0, h: 0.5, v: 0.5, eyeV: 0, pitch: 1 };

        const gazeHold = new GazeHold();

        let noFaceHold = 0;

        const smooth = (buf: number[], val: number) => {

            buf.push(val);

            if (buf.length > SMOOTH_N) buf.shift();

            return buf.reduce((a, b) => a + b, 0) / buf.length;

        };

        const normalizeBetween = (value: number, a: number, b: number) => {

            const min = Math.min(a, b);

            const max = Math.max(a, b);

            return (value - min) / Math.max(max - min, 1e-6);

        };



        let faceMesh = faceMeshWarmRef.current;

        if (!faceMesh) {

            const { FaceMesh } = await import("@mediapipe/face_mesh");

            faceMesh = new FaceMesh({

                locateFile: (file: string) =>

                    `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${file}`,

            });

            faceMesh.setOptions({

                maxNumFaces: 1,

                refineLandmarks: true,

                minDetectionConfidence: 0.5,

                minTrackingConfidence: 0.5,

            });

            faceMeshWarmRef.current = faceMesh;

        }



        if (!objectDetectorRef.current) {

            (async () => {

                try {

                    const { ObjectDetector, FilesetResolver } = await import("@mediapipe/tasks-vision");

                    const vision = await FilesetResolver.forVisionTasks(

                        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.0/wasm"

                    );

                    objectDetectorRef.current = await ObjectDetector.createFromOptions(vision, {

                        baseOptions: {

                            modelAssetPath:

                                "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite",

                            delegate: "CPU",

                        },

                        scoreThreshold: 0.5,

                        runningMode: "VIDEO",

                    });

                } catch (e) {

                    console.warn("[ObjectDetector] load failed:", e);

                }

            })();

        }



        faceMesh.onResults((results: any) => {

            const currentPhase = phaseRef.current;

            if (currentPhase !== "preview" && currentPhase !== "recording") return;

            const isRecording = currentPhase === "recording";



            const now = performance.now();

            const dt = Math.min(Math.max((now - lastFrameTimeRef.current) / 1000, 0), 0.12);



            if (!results.multiFaceLandmarks || results.multiFaceLandmarks.length === 0) {

                camera.current.centered = false; camera.current.since = 0; gazeHold.reset();
                noFaceHold += dt;

                if (isRecording && noFaceHold >= 0.8) accumulateDistraction("no_face", dt);

                const canvas = canvasRef.current;

                if (canvas) canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);

                return;

            }

            noFaceHold = 0;

            if (isRecording && results.multiFaceLandmarks.length > 1) {

                accumulateDistraction("multiple_people", dt);

            }



            const lm = results.multiFaceLandmarks[0];

            const nose = lm[1], mouth = lm[14];

            const leftEye = lm[33], rightEye = lm[263];

            const rawHH = (nose.x - leftEye.x) / Math.max(rightEye.x - leftEye.x, 1e-6);

            const rawHV = (nose.y - leftEye.y) / Math.max(mouth.y - nose.y, 1e-6);

            const lOuter = lm[33],  lInner = lm[133], lTop = lm[159], lBot = lm[145];

            const rOuter = lm[263], rInner = lm[362], rTop = lm[386], rBot = lm[374];

            const liris = lm[468], riris = lm[473];

            if (!liris || !riris) { gazeHold.reset(); return; }



            const rawPH = (

                normalizeBetween(liris.x, lOuter.x, lInner.x) +

                normalizeBetween(riris.x, rOuter.x, rInner.x)

            ) / 2;

            const rawPV = (

                normalizeBetween(liris.y, lTop.y, lBot.y) +

                normalizeBetween(riris.y, rTop.y, rBot.y)

            ) / 2;

            // Vertical pupil offset relative to eye corners. Corners stay much

            // more stable than eyelids, which move with the pupil up/down.

            const eyeVerticalOffset = (

                iris: { x: number; y: number },

                outer: { x: number; y: number },

                inner: { x: number; y: number },

            ) => {

                const centerY = (outer.y + inner.y) / 2;

                const eyeWidth = Math.max(

                    Math.hypot(inner.x - outer.x, inner.y - outer.y),

                    1e-6,

                );

                return (iris.y - centerY) / eyeWidth;

            };

            const rawEyeV = (

                eyeVerticalOffset(liris, lOuter, lInner) +

                eyeVerticalOffset(riris, rOuter, rInner)

            ) / 2;

            const eyeOpenness = (

                top: { x: number; y: number },

                bot: { x: number; y: number },

                outer: { x: number; y: number },

                inner: { x: number; y: number },

            ) => {

                const lidGap = Math.hypot(bot.x - top.x, bot.y - top.y);

                const eyeWidth = Math.max(

                    Math.hypot(inner.x - outer.x, inner.y - outer.y),

                    1e-6,

                );

                return lidGap / eyeWidth;

            };

            // A blink collapses the lid gap and makes the iris landmark jump upward.

            const eyesClosed = (

                eyeOpenness(lTop, lBot, lOuter, lInner) +

                eyeOpenness(rTop, rBot, rOuter, rInner)

            ) / 2 < 0.12;

            const hH = smooth(bufHH, rawHH);

            const hV = smooth(bufHV, rawHV);

            const pH = smooth(bufPH, rawPH);

            const pV = smooth(bufPV, rawPV);

            const eyeV = smooth(bufEyeV, rawEyeV);

            // Very short neutral calibration (~8 processed frames, typically <0.5s).

            if (gazeCenter.samples < 8) {
                if (eyesClosed || !Number.isFinite(hV)) return;
                gazeCenter.pitch = (gazeCenter.pitch * gazeCenter.samples + hV) / (gazeCenter.samples + 1);

                gazeCenter.h = ((gazeCenter.h * gazeCenter.samples) + pH) / (gazeCenter.samples + 1);

                gazeCenter.v = ((gazeCenter.v * gazeCenter.samples) + pV) / (gazeCenter.samples + 1);

                gazeCenter.eyeV = ((gazeCenter.eyeV * gazeCenter.samples) + eyeV) / (gazeCenter.samples + 1);

                gazeCenter.samples += 1;

            } else if (isRecording) {

                const relH = pH - gazeCenter.h;

                const relV = pV - gazeCenter.v;

                const relEyeV = eyeV - gazeCenter.eyeV;



                // Right/left/up are immediate. Full head turns are also detected.

                const lookLeft = (!eyesClosed && relH > 0.11) || hH < 0.30;

                const lookRight = (!eyesClosed && relH < -0.11) || hH > 0.70;

                const lookUp = !eyesClosed && (relEyeV < -0.025 || relV < -0.07 || hV < gazeCenter.pitch - 0.45);

                const lookDown = !eyesClosed && (relEyeV > 0.035 || relV > 0.09 || hV > gazeCenter.pitch + 0.65);



                const detected = lookLeft ? "gaze_left" : lookRight ? "gaze_right" : eyesClosed ? "" : lookUp ? "gaze_up" : lookDown ? "gaze_down" : "";
                const gaze = camera.current;
                if (detected || eyesClosed) { gaze.centered = false; gaze.since = 0; }
                else {
                    if (!gaze.since) gaze.since = now;
                    gaze.centered = now - gaze.since >= 450;
                    if (gaze.centered) warnedDirection.current = "";
                    front();
                }
                // Ignore quick glances; record the whole interval only after it qualifies.
                const qualifiedSeconds = gazeHold.update(detected, now, dt);
                if (detected && qualifiedSeconds > 0) {
                    accumulateDistraction(detected, qualifiedSeconds);
                    warn(detected);
                }
                // Slowly absorb tiny phone-angle drift only while clearly centered.

                if (!lookLeft && !lookRight && !lookUp && !lookDown) {

                    gazeCenter.h = gazeCenter.h * 0.995 + pH * 0.005;

                    gazeCenter.v = gazeCenter.v * 0.995 + pV * 0.005;

                    gazeCenter.eyeV = gazeCenter.eyeV * 0.995 + eyeV * 0.005;

                }

            }



            const canvas = canvasRef.current;

            if (canvas && isRecording) {

                const ctx = canvas.getContext("2d");

                if (ctx) {

                    const W = canvas.width, H = canvas.height;

                    ctx.clearRect(0, 0, W, H);

                    const totalAcc = Object.values(antiCheatAlertsRef.current).reduce((a, b) => a + b, 0);

                    const color = totalAcc > 3 ? "#ff4d4d" : totalAcc > 0.5 ? "#e0e0e0" : "#4ade80";

                    ctx.fillStyle = color;

                    ctx.globalAlpha = 0.55;

                    for (const p of lm) {

                        ctx.beginPath();

                        ctx.arc(p.x * W, p.y * H, 1.1, 0, Math.PI * 2);

                        ctx.fill();

                    }

                    ctx.globalAlpha = 1;



                    [

                        { iris: liris, outer: lOuter, inner: lInner, top: lTop, bot: lBot },

                        { iris: riris, outer: rOuter, inner: rInner, top: rTop, bot: rBot },

                    ].forEach(({ iris, outer, inner, top, bot }) => {

                        const minX = Math.min(outer.x, inner.x) * W;

                        const maxX = Math.max(outer.x, inner.x) * W;

                        const minY = Math.min(top.y, bot.y) * H;

                        const maxY = Math.max(top.y, bot.y) * H;

                        const neutralX = minX + gazeCenter.h * (maxX - minX);

                        const neutralY = minY + gazeCenter.v * (maxY - minY);

                        const irisX = iris.x * W;

                        const irisY = iris.y * H;

                        const active =

                            Math.abs(irisX - neutralX) > (maxX - minX) * 0.14 ||

                            Math.abs(irisY - neutralY) > (maxY - minY) * 0.16;



                        ctx.strokeStyle = active ? "#ff4d5d" : "#4ade80";

                        ctx.lineWidth = 2.5;

                        ctx.beginPath();

                        ctx.moveTo(neutralX, neutralY);

                        ctx.lineTo(irisX, irisY);

                        ctx.stroke();

                        ctx.beginPath();

                        ctx.arc(irisX, irisY, 6.5, 0, Math.PI * 2);

                        ctx.fillStyle = active ? "#ff4d5d" : "#ffffff";

                        ctx.fill();

                        ctx.strokeStyle = "#0a0a0a";

                        ctx.lineWidth = 1.5;

                        ctx.stroke();

                    });

                }

            }

        });



        const runDetection = async () => {

            if (detectionGenRef.current !== gen) return;

            try {

                const video = videoRef.current;

                if (video && video.readyState >= 2) {

                    const now = performance.now();

                    procCanvas.width  = video.videoWidth  || 640;

                    procCanvas.height = video.videoHeight || 480;

                    procCtx.drawImage(video, 0, 0);

                    await faceMesh.send({ image: procCanvas });



                    if (phaseRef.current === "recording" && objectDetectorRef.current) {

                        const detections = objectDetectorRef.current.detectForVideo(video, now);

                        for (const detection of detections.detections) {

                            const label = (detection.categories[0]?.categoryName || "").toLowerCase();

                            const dt2 = Math.min((now - lastFrameTimeRef.current) / 1000, 0.12);

                            if (["cell phone", "mobile phone", "phone"].includes(label)) {

                                accumulateDistraction("phone_detected", dt2);

                            } else if (["book", "notebook"].includes(label)) {

                                accumulateDistraction("book_detected", dt2);

                            }

                        }

                    }

                    lastFrameTimeRef.current = now;

                }

            } catch (e) {

                console.warn("[runDetection] frame error:", e);

            }

            if (detectionGenRef.current === gen) {

                requestAnimationFrame(runDetection);

            }

        };

        requestAnimationFrame(runDetection);

    };



    // Calibrate silently during preview; draw/monitor only while recording.

    useEffect(() => {

        if (stream && !coveredFace) {

            initFaceMesh();

            return;

        }

        detectionGenRef.current++;

        const canvas = canvasRef.current;

        canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);

    }, [stream, coveredFace]);



    // InsightFace verification during recording. Gaze stays local for real-time response.

    useEffect(() => {

        if (phase !== "recording" || !stream) return;



        faceScoresRef.current = [];

        let cancelled = false;

        let faceBusy = false;



        const checkFace = async () => {

            if (cancelled || faceBusy || !hasServerFaceRef.current) return;

            const video = videoRef.current;

            if (!video || video.readyState < 2) return;

            faceBusy = true;

            try {

                const fd = await buildFaceVerifyForm(video, examToken);

                const { data } = await api.post("/face/verify", fd, {

                    headers: { "Content-Type": "multipart/form-data" },

                    timeout: 45_000,

                });

                if (typeof data?.similarity_score === "number") {

                    faceScoresRef.current.push(data.similarity_score);

                }

                if (data?.no_face) {

                    accumulateDistraction("no_face", 1.2);

                } else if (data?.status === "mismatch" || (

                    data?.similarity_score != null && data.similarity_score < 45

                )) {

                    accumulateDistraction("face_mismatch", 1.2);

                }

            } catch { /* transient */ }

            finally { faceBusy = false; }

        };



        checkFace();

        const faceIv = setInterval(checkFace, 4000);

        return () => {

            cancelled = true;

            clearInterval(faceIv);

        };

    }, [phase, stream]);



    // ── START EXAM: info → preview ────────────────────────────────────────────

    const startExam = useCallback(async () => {

        if (admissionBlock || !checkDetails(detailsRef.current)) return;

        if (!question) { setErrorMsg(t("exam.noQuestion")); return; }

        setErrorMsg("");



        try {

            await api.get("/users/me");

        } catch (e: any) {

            const status = e?.response?.status;

            if (status === 401 || status === 403) {

                localStorage.removeItem("token");

                setErrorMsg(t("exam.sessionExpired"));

                return;

            }

        }



        let s: MediaStream;

        try {

            try {

                s = await navigator.mediaDevices.getUserMedia({

                    video: {

                        facingMode: "user",

                        width: { ideal: 960 },

                        height: { ideal: 960 },

                    },

                    audio: {

                        echoCancellation: true,

                        noiseSuppression: true,

                        autoGainControl: true,

                    },

                });

            } catch {

                s = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });

            }

        } catch {

            setErrorMsg(t("exam.permission"));

            return;

        }



        setStream(s);

        if (videoRef.current) {

            videoRef.current.srcObject = s;

            videoRef.current.play().catch(() => {});

        }

        sittingIdRef.current = 0;
        if (question.khokha_enabled) await prepareMicrophone(s);
        stopping.current = false;
        if (question.khokha_enabled) {
            setCapture("avatar");
            playCue("welcome");
        } else {
            setCapture("side");
        }
        setPhase("preview");

        phaseRef.current = "preview";



        // Reset anti-cheat counters

        antiCheatAlertsRef.current = {};

        lastFrameTimeRef.current = performance.now();

        lastAlertTimeRef.current = 0;

    }, [studentName, studentId, question, checkDetails, admissionBlock]);



    // ── START RECORDING: preview → recording ─────────────────────────────────

    const startRecording = useCallback(async () => {

        if (!stream || !examToken || admissionPendingRef.current || phaseRef.current !== "preview") return;
        if (question?.khokha_enabled && !mic.current?.ready) await prepareMicrophone(stream);
        if (question?.khokha_enabled && !mic.current?.ready) {
            setErrorMsg(l("الميكروفون مش جاهز لتفاعل خوخة. اتأكد من إذن الميكروفون وجرب البداية تاني؛ المحاولة لسه ما بدأتش.", "The microphone is not ready. Check microphone permission and retry; no attempt has started."));
            return;
        }
        if (admissionPendingRef.current || phaseRef.current !== "preview") return;
        let sittingId = 0;
        admissionPendingRef.current = true;
        setAdmittingExam(true);
        try {
            const { data } = await api.get(`/exams/access-check/${examToken}`);
            const session = data?.session;
            if (!session) throw new Error("Missing exam session");
            sittingId = session.id;
            sessionDeadlineRef.current = Date.now() + Math.max(0, session.remaining_seconds) * 1000;
            const answered: number[] = session.answered_question_ids || [];
            const next = allQuestions.findIndex((q) => !answered.includes(q.id));
            if (next >= 0 && next !== currentQIndex) {
                sittingId = 0;
                setCurrentQIndex(next);
                setQuestion(allQuestions[next]);
                setTimeLeft(Math.min(allQuestions[next].timeLimit, sessionSecondsLeft()));
                return;
            }
        } catch (error) {
            const message = getApiErrorMessage(error, l("تعذّر بدء الامتحان. حاول بعد قليل.", "Unable to start the exam. Retry shortly."));
            setErrorMsg(message);
            setVoiceHint(message);
            setCapture("side");
            playCue("waiting");
            return;
        } finally {
            if (!sittingId) { admissionPendingRef.current = false; setAdmittingExam(false); }
        }

        if (sessionSecondsLeft() <= 0) {
            admissionPendingRef.current = false; setAdmittingExam(false);
            // The server would refuse the answer: say so now instead of after a recording.
            setErrorMsg(l("وقت الامتحان خلص.", "The exam time is over."));
            return;
        }

        setErrorMsg("");

        startedAtRef.current = new Date().toISOString();

        chunksRef.current = [];



        stopping.current = false;
        finishAll.current = false;
        camera.current = { centered: false, since: 0, warned: 0, last: 0 };
        setVoiceHint("");
        sittingIdRef.current = sittingId;
        warnedDirection.current = "";
        answerGate.current.start();
        if (mic.current) mic.current.beginAnswer();
        else {
            const rec = new MediaRecorder(new MediaStream(stream.getAudioTracks()));
            rec.ondataavailable = e => { if (e.data.size) chunksRef.current.push(e.data); };
            rec.start(100);
            recorderRef.current = rec;
            setVoiceHint(l("التحكم بالصوت غير متاح. استخدم الأزرار.", "Khokha microphone is unavailable. The exam will not start until it works; press Start to retry."));
        }
        setCapture("answer");
        if (question?.khokha_enabled) playCue("listening");
        // Fresh timers — preview wait must not count as gaze/violation time

        antiCheatAlertsRef.current = {};

        faceScoresRef.current = [];

        lastFrameTimeRef.current = performance.now();

        lastAlertTimeRef.current = 0;

        lastAlertTypeRef.current = "";

        // Time spent reading counts on the server clock: the recording gets what is left of both.
        setTimeLeft((p) => Math.min(p, sessionSecondsLeft()));

        setPhase("recording");

        phaseRef.current = "recording";
        admissionPendingRef.current = false; setAdmittingExam(false);

    }, [stream, examToken, allQuestions, currentQIndex, l]);



    startVoice.current = () => { void startRecording(); };

    // ── STOP + SUBMIT ─────────────────────────────────────────────────────────

    const stopAndSubmit = async (endExam = false) => {
        if (phaseRef.current !== "recording" || stopping.current) return;
        const finalVideo = videoRef.current;
        stopping.current = true;
        finishAll.current = endExam;
        setPhase("processing");
        phaseRef.current = "processing";
        const rec = recorderRef.current;
        const capture = mic.current;
        mic.current = null;
        recorderRef.current = null;
        const blob = capture ? await capture.finish() : await new Promise<Blob>(resolve => {
            if (!rec || rec.state === "inactive") { resolve(new Blob()); return; }
            rec.onstop = () => resolve(new Blob(chunksRef.current, { type: rec.mimeType }));
            rec.stop();
        });
            // Guarantee at least one Face ID reading before releasing the camera.

            const video = finalVideo;

            if (hasServerFaceRef.current && video && video.readyState >= 2) {

                try {

                    const fd = await buildFaceVerifyForm(video, examToken);

                    const { data } = await api.post("/face/verify", fd, {

                        headers: { "Content-Type": "multipart/form-data" },

                        timeout: 45_000,

                    });

                    if (typeof data?.similarity_score === "number") {

                        faceScoresRef.current.push(data.similarity_score);

                    }

                } catch {

                    // Submission still succeeds; report will show no valid Face ID reading.

                }

            }



            // Stop camera (RAF loop stops itself when video disappears)

            stream?.getTracks().forEach(t => t.stop());

            setStream(null);



        submissionKeyRef.current = newSubmissionKey();
        lastBlobRef.current = blob;
        await submitToBackend(blob);
    };
    finishVoice.current = () => { void stopAndSubmit(true); };
    const forceStop = () => { void stopAndSubmit(false); };

    // ── Submit to backend ─────────────────────────────────────────────────────

    // Submits the answer; only marks the exam as "done" on a real success

    // (response carries an id). Anything else -> "failed" with the actual error.

    const submitToBackend = async (blob: Blob) => {

        if (!question?.id) {

            setErrorMsg(l("السؤال ماتحمّلش. افتح رابط الامتحان تاني.", "The question didn't load. Open the exam link again."));

            setPhase("failed");

            return;

        }

        const finishedAt = new Date().toISOString();

        const recSec = Math.max(

            1,

            (new Date(finishedAt).getTime() - new Date(startedAtRef.current).getTime()) / 1000

        );

        const clampedAlerts: Record<string, number> = {};

        for (const [k, v] of Object.entries(antiCheatAlertsRef.current)) {

            clampedAlerts[k] = Math.min(v, recSec);

        }



        const fd = new FormData();

        fd.append("question_id", String(question.id));

        fd.append("student_name", studentName);

        fd.append("student_number", studentId);

        if (blob.size > 44) fd.append("audio", blob, blob.type.includes("wav") ? "answer.wav" : blob.type.includes("mp4") ? "answer.mp4" : "answer.webm");
        if (finishAll.current) fd.append("finish_exam", "true");

        fd.append("anti_cheat_alerts", JSON.stringify(clampedAlerts));

        // No face_score: the server computes it from the face checks it recorded for this exam.

        fd.append("started_at", startedAtRef.current);

        fd.append("finished_at", finishedAt);

        if (submissionKeyRef.current) fd.append("submission_key", submissionKeyRef.current);



        setCanResend(false);

        try {

            // The server only stores the answer and queues it for grading, so this is an upload,
            // not a wait for the grade; the long timeout is for slow connections.
            const res = await api.post("/exams/submit", fd, {

                headers: { "Content-Type": "multipart/form-data" },

                timeout: 300_000,

            });

            if (res.data?.id) {

                lastBlobRef.current = null;

                localStorage.setItem(PENDING_GRADING_KEY, JSON.stringify({
                    examToken,
                    questionId: question.id,
                    endedExam: finishAll.current,
                    submissionId: res.data.id,
                    submissionKey: submissionKeyRef.current,
                } satisfies PendingGrading));

                applyGradingStatus(res.data);

                // Check if there are more questions in the group

                const nextIdx = currentQIndex + 1;

                if (!finishAll.current && nextIdx < allQuestions.length) {

                    setPhase("done");

                } else {

                    localStorage.removeItem("pendingExamToken");

                    setPhase("done");

                }

            } else {

                setErrorMsg(l("إجابتك ماتسجلتش لأن السيرفر رد بشكل مش متوقع. جرّب تاني.", "Your answer wasn't saved because the server replied unexpectedly. Try again."));

                setPhase("failed");

            }

        } catch (e: any) {

            const status = e?.response?.status;

            if (status === 401 || status === 403) {

                localStorage.removeItem("token");

                setErrorMsg(t("exam.sessionExpired"));

                setPhase("failed");

                return;

            }

            // A calm, specific sentence for the student (never "error 500"); details stay in the console

            const msg = getApiErrorMessage(e, l("إجابتك ماتسجلتش. جرّب تاني.", "Your answer wasn't saved. Try again."));

            console.error("[ExamRoom] submit error:", status, e?.response?.data, e);

            setErrorMsg(msg);

            // No answer, a timeout or a server-side error: the recording is still here, and resending
            // it under the same key can never create a second answer (the server returns the first).
            setCanResend(!!lastBlobRef.current && (!status || status >= 500 || status === 429));

            setPhase("failed");

        }

    };



    useEffect(() => () => { mic.current?.dispose(); }, []);

    // ── Cleanup on unmount ────────────────────────────────────────────────────

    useEffect(() => {

        return () => {

            stream?.getTracks().forEach(t => t.stop());

        };

    }, [stream]);



    // ─── Helpers ──────────────────────────────────────────────────────────────

    const mmss = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, s) % 60).padStart(2, "0")}`;

    const totalMinutes = allQuestions.reduce((sum, q) => sum + Math.round(q.timeLimit / 60), 0);

    const multi = allQuestions.length > 1;

    const lowTime = phase === "recording" && timeLeft <= 30;

    const progress = question ? 1 - timeLeft / Math.max(question.timeLimit, 1) : 0;



    const goToNextQuestion = async () => {

        const nextIdx = currentQIndex + 1;

        setCurrentQIndex(nextIdx);

        setQuestion(allQuestions[nextIdx]);

        setTimeLeft(Math.min(allQuestions[nextIdx].timeLimit, sessionSecondsLeft()));

        setResult(null);

        setGrading(null);

        forgetPendingGrading();

        setErrorMsg("");

        antiCheatAlertsRef.current = {};

        lastFrameTimeRef.current = performance.now();

        lastAlertTimeRef.current = 0;

        let nextStream = stream;

        // Re-request camera if stream died

        try {

            let s = stream;

            if (!s || !s.active) {

                s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 960 }, height: { ideal: 960 } }, audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });

                setStream(s);

            }

            nextStream = s;

            if (videoRef.current) {

                videoRef.current.srcObject = s;

                videoRef.current.play().catch(() => {});

            }

        } catch { /* camera may still be available from before */ }

        sittingIdRef.current = 0;
        stopping.current = false;
        if (nextStream?.active && question?.khokha_enabled) await prepareMicrophone(nextStream);
        setCapture("side");
        if (question?.khokha_enabled) playCue("waiting");
        setPhase("preview");

        phaseRef.current = "preview";

    };



    // ═════════════════════════════════════════════════════════════════════════

    //  UI

    // ═════════════════════════════════════════════════════════════════════════



    if (phase === "loading") return <PageLoader fullscreen />;



    if (phase === "accommodation_required") return <Sheet><Panel className="p-6 sm:p-8">
        <h1 className="text-xl font-bold">{l("بانتظار اعتماد المحاضر للهوية", "Waiting for lecturer identity approval")}</h1>
        <p className="mt-3">{l("تم إرسال طلب وضع النقاب لهذا الامتحان. تواصلي مع المحاضر للتحقق المناسب، ثم تحققي من حالة الطلب. لا يلزم كشف الوجه أمام الكاميرا.","Your covered-face request was sent for this exam. Contact your lecturer for appropriate verification, then check the request status. Uncovering on camera is not required.")}</p>
        <Button className="mt-5" onClick={()=>window.location.reload()}>{l("تحقق من الموافقة", "Check approval")}</Button>
        <Button variant="ghost" className="ms-3" onClick={()=>navigate("/dashboard")}>{l("العودة", "Back")}</Button>
    </Panel></Sheet>;

    if (phase === "voice_required") return (

        <Sheet>

            <Panel className="p-6 sm:p-8">

                <div className="mb-5 flex size-12 items-center justify-center rounded-full bg-warn-wash text-warn"><ScanFace className="size-6" aria-hidden /></div>

                <h1 className="text-2xl font-bold">{l("سجّل وجهك وصوتك الأول", "Register your face and voice first")}</h1>

                <p className="mt-2 text-ink-2">

                    {l("قبل أول امتحان لازم نسجّل شكل وشك ونبرة صوتك، عشان نتأكد إن انت اللي بتجاوب. بياخد حوالي دقيقتين ومرة واحدة بس.",

                        "Before your first exam we record your face and voice so we can confirm it's you answering. It takes about two minutes, once.")}

                </p>

                <Button size="lg" className="mt-6 w-full" onClick={() => setShowEnroll(true)}>{l("ابدأ التسجيل", "Start registration")}</Button>

                <Button variant="ghost" className="mt-2 w-full" onClick={() => navigate("/dashboard")}>{l("مش دلوقتي", "Not now")}</Button>

            </Panel>

            <VoiceEnrollmentModal isOpen={showEnroll} onClose={() => setShowEnroll(false)} onSuccess={() => window.location.reload()} />

        </Sheet>

    );



    if (phase === "info") return (

        <Sheet wide><div className="overflow-hidden rounded-[24px] border border-rule bg-sheet shadow-float"><div className="p-6 sm:p-8">

                <ol className="mb-6 flex items-center gap-2 text-xs font-medium text-ink-3" aria-label={l("خطوات الامتحان", "Exam steps")}>

                    {[l("بياناتك", "Your details"), l("الكاميرا", "Camera"), l("الإجابة", "Answer")].map((label, i) => (

                        <li key={label} aria-current={i === 0 ? "step" : undefined} className="flex items-center gap-2">

                            {i > 0 && <span className="h-px w-5 bg-rule-strong" aria-hidden />}

                            <span className={cn("flex size-5 items-center justify-center rounded-full font-display text-[0.6875rem]", i === 0 ? "bg-pen text-pen-ink" : "bg-sheet-2 text-ink-3 ring-1 ring-rule")}>{i + 1}</span>

                            <span className={i === 0 ? "text-ink" : undefined}>{label}</span>

                        </li>

                    ))}

                </ol>

                <h1 className="text-2xl font-bold">{l("قبل ما تبدأ", "Before you start")}</h1>

                <div className="mt-5"><ExamPrivacyNotice compact khokhaEnabled={question?.khokha_enabled} /></div>

                {question ? (

                    <p className="mt-2 text-ink-2">

                        {multi

                            ? l(`الامتحان فيه ${countOf("ar", allQuestions.length, NOUNS.question)}، ومعاك حوالي ${countOf("ar", totalMinutes, NOUNS.minute)} للإجابة عليهم بصوتك.`, `This exam has ${allQuestions.length} questions — about ${totalMinutes} minutes of speaking.`)

                            : l(`سؤال واحد، ومعاك ${countOf("ar", totalMinutes, NOUNS.minute)} للإجابة بصوتك.`, `One question, with ${totalMinutes} minute${totalMinutes === 1 ? "" : "s"} to answer out loud.`)}

                    </p>

                ) : (

                    <p className="mt-2 text-ink-2">{l("أكّد بياناتك.", "Confirm your details.")}</p>

                )}



                {errorMsg && <Alert tone="error" className="mt-5">{errorMsg}</Alert>}
                {admissionBlock && <Alert className="mt-5">
                    <p>{admissionBlock.reason === "account_quota_exhausted"
                        ? l("رصيد محاولات الطلاب في حساب المحاضر انتهى. الامتحان ما بدأش، ومفيش محاولة اتخصمت منك.", "Your lecturer's student-attempt allowance is exhausted. The exam has not started and no attempt was charged.")
                        : admissionBlock.submission_id
                            ? l("إجابتك اتسلّمت بالفعل في المحاولة السابقة.", "Your answer was already submitted in the previous attempt.")
                            : l("المحاولات المتاحة للامتحان ده خلصت.", "No attempts remain for this exam.")}</p>
                    {admissionBlock.reason !== "account_quota_exhausted" && <p className="mt-2">{l(`المحاولات المستخدمة ${admissionBlock.attempts_used} من ${admissionBlock.max_attempts}. تجربة جديدة محتاجة محاولة إضافية من الدكتور.`, `Attempts used: ${admissionBlock.attempts_used} of ${admissionBlock.max_attempts}. Ask your lecturer for an additional attempt.`)}</p>}
                    {admissionBlock.submission_id && <Button variant="secondary" className="mt-3" onClick={async () => {
                        try {
                            const { data } = await api.get(`/exams/submissions/${admissionBlock.submission_id}/grading`);
                            const index = allQuestions.findIndex(q => q.id === admissionBlock.question_id);
                            if (index >= 0) { setCurrentQIndex(index); setQuestion(allQuestions[index]); }
                            finishAll.current = true;
                            applyGradingStatus(data);
                            setPhase("done");
                        } catch (error) { setErrorMsg(getApiErrorMessage(error, l("تعذر عرض الإجابة. حاول مرة تانية.", "Unable to show the answer. Try again."))); }
                    }}>{l("عرض حالة إجابتي", "View my answer status")}</Button>}
                </Alert>}




                <div ref={detailsRef} className="mt-6 grid gap-4">

                    <Field label={l("الاسم بالكامل", "Full name")} htmlFor="ex-name" error={detailErrors["ex-name"] && l("اكتب اسمك زي ما هو في الكشف.", "Write your name as it appears on the class list.")}>

                        <Input id="ex-name" required value={studentName} onChange={(e) => { setStudentName(e.target.value); clearDetail("ex-name"); }} autoComplete="name" />

                    </Field>

                    <Field label={l("الرقم الجامعي", "Student number")} htmlFor="ex-id" error={detailErrors["ex-id"] && l("اكتب رقمك الجامعي.", "Write your student number.")}>

                        <Input id="ex-id" required value={studentId} onChange={(e) => { setStudentId(e.target.value); clearDetail("ex-id"); }} inputMode="numeric" className="tabular" data-autofocus autoFocus />

                    </Field>

                </div>



                <section className="mt-6 rounded-2xl border border-sky-500/30 bg-sky-500/[0.07] p-4 sm:p-5" aria-labelledby="exam-guide-title">

                    <h2 id="exam-guide-title" className="mb-3 flex items-center gap-2 text-base font-bold text-ink">

                        <Lightbulb className="size-5 text-sky-600 dark:text-sky-400" aria-hidden />

                        {l("إرشادات مهمة قبل الامتحان", "Important tips before you start")}

                    </h2>

                    <ul className="grid gap-2.5 text-sm text-ink-2 sm:grid-cols-2">

                        {[

                            { icon: Volume2, text: l("اقعد في مكان هادي بعيد عن الدوشة والأصوات العالية.", "Sit somewhere quiet, away from noise.") },

                            { icon: Mic, text: l("اتكلم بصوت واضح ومسموع وبسرعة طبيعية، وقرّب من الميكروفون.", "Speak clearly at a normal pace, close to the microphone.") },

                            { icon: Lightbulb, text: l("خلي الإضاءة كويسة وقدّامك، مش وراك، عشان وشك يبان واضح.", "Use good light in front of you (not behind) so your face is clear.") },

                            { icon: Eye, text: l("بص على الشاشة طول الإجابة. النظر يمين وشمال كتير بيتسجل للدكتور.", "Keep looking at the screen — frequent looking away is reported.") },

                            { icon: PhoneOff, text: l("بعّد الموبايل والكتب والورق، ومحدش يكون معاك في الأوضة.", "No phones, books or notes, and nobody else in the room.") },

                            { icon: Wifi, text: l("اتأكد إن النت مستقر، وما تقفلش الصفحة لحد ما الإجابة تتسلّم.", "Use a stable connection and don't close the page until it's submitted.") },

                        ].map(({ icon: Icon, text }) => (

                            <li key={text} className="flex gap-2.5 rounded-xl bg-sheet/70 p-2.5">

                                <Icon className="mt-0.5 size-4 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden />

                                <span>{text}</span>

                            </li>

                        ))}

                    </ul>

                    <p className="mt-3 flex gap-2 text-xs text-ink-3">

                        <Camera className="size-3.5 shrink-0" aria-hidden />

                        {question?.khokha_enabled
                            ? l("هنطلب إذن الكاميرا والميكروفون. بعد دخول الغرفة قول «جاهز» أو اضغط «ابدأ الإجابة»؛ السؤال والوقت بيبدأوا ساعتها.", "We'll ask for camera and microphone access. Say ready or press Start answering.")
                            : l("هنطلب إذن الكاميرا والميكروفون. اضغط «ابدأ الإجابة» لإظهار السؤال وبدء الوقت.", "Allow camera and microphone, then press Start answering to show the question and start the timer.")}

                    </p>

                    <label className="mt-4 flex cursor-pointer items-center gap-2.5 rounded-xl border border-rule bg-sheet px-3 py-2.5 text-sm font-bold text-ink">

                        <input

                            type="checkbox"

                            checked={guideAccepted}

                            onChange={(e) => setGuideAccepted(e.target.checked)}

                            className="size-4 accent-[#6F4E37]"

                        />

                        {question?.khokha_enabled
                            ? l("قرأت الإرشادات وإشعار الخصوصية وأوافق على إرسال إجابتي الصوتية إلى خدمة التفريغ الصوتي لتحويلها إلى نص وفهم أوامر خوخة.", "I agree to audio transcription and Khokha voice controls as described in the privacy notice.")
                            : l("قرأت الإرشادات وإشعار الخصوصية وأوافق على إرسال إجابتي الصوتية للتفريغ والتصحيح.", "I agree to audio transcription and grading as described in the privacy notice.")}

                    </label>

                </section>



                <Button size="lg" className="mt-6 w-full" onClick={startExam} disabled={!question || !guideAccepted || !!admissionBlock}>

                    <Camera className="size-5" aria-hidden />{l("تشغيل الكاميرا", "Turn on camera")}

                </Button>

                <p className="mt-3 text-center text-xs text-ink-3">{l("السؤال مش هيظهر لسه. هتشوف الكاميرا الأول وتجهّز براحتك.", "The question won't show yet. You'll see your camera first and get settled.")}</p>



                <div className="mt-6 flex justify-center border-t border-rule pt-5">

                    <BreathingCoach className="w-full max-w-sm" />

                </div>

            </div>

            </div>

        </Sheet>

    );



    if (phase === "processing") return (

        <Sheet>

            <div className="text-center" role="status" aria-live="polite">

                <LogoMark size={64} className="mx-auto animate-pulse" />

                <h1 className="mt-6 text-2xl font-bold">{l("بنسلّم إجابتك", "Sending your answer")}</h1>

                <p className="mt-2 text-ink-2">{l("خليك في الصفحة دي لحد ما التسجيل يوصل. التصحيح بيكمل بعدها لوحده.", "Stay on this page until the recording arrives. Grading carries on by itself after that.")}</p>

                <ol className="mx-auto mt-8 max-w-xs space-y-3 text-start text-sm text-ink-2">

                    {[

                        l("رفع التسجيل", "Uploading the recording"),

                        l("حفظ إجابتك", "Saving your answer"),

                        l("إضافتها لطابور التصحيح", "Adding it to the grading queue"),

                    ].map((s, i) => (

                        <li key={s} className="flex items-center gap-3">

                            <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-rule-strong font-display text-xs tabular">{i + 1}</span>

                            {s}

                        </li>

                    ))}

                </ol>

            </div>

        </Sheet>

    );



    if (phase === "failed") return (

        <Sheet>

            <Panel className="p-6 sm:p-8">

                <div className="mb-5 flex size-12 items-center justify-center rounded-full bg-warn-wash text-warn"><AlertCircle className="size-6" aria-hidden /></div>

                <h1 className="text-2xl font-bold">{l("الإجابة ماتسلّمتش", "Your answer wasn't submitted")}</h1>

                <p className="mt-2 text-ink-2">

                    {l("حصلت مشكلة في الاتصال بالسيرفر. ارجع للوحة التحكم وابدأ الامتحان تاني، أو كلّم المحاضر لو المشكلة اتكررت.",

                        "Something went wrong reaching the server. Go back and start the exam again, or contact your lecturer if it keeps happening.")}

                </p>

                {errorMsg && <p className="mt-4 rounded-[var(--radius-control)] bg-sheet-2 px-3 py-2 text-sm text-ink-3 [overflow-wrap:anywhere]">{errorMsg}</p>}

                {canResend && lastBlobRef.current && (
                    <Button size="lg" className="mt-6 w-full" onClick={() => { setPhase("processing"); submitToBackend(lastBlobRef.current!); }}>
                        {l("ابعت نفس الإجابة تاني", "Send the same answer again")}
                    </Button>
                )}

                <Button size="lg" variant={canResend ? "ghost" : undefined} className={cn(canResend ? "mt-2" : "mt-6", "w-full")} onClick={() => navigate("/dashboard")}>{l("الرجوع للوحة التحكم", "Back to dashboard")}</Button>

            </Panel>

        </Sheet>

    );



    if (phase === "done") {

        const hasNext = !finishAll.current && currentQIndex + 1 < allQuestions.length;

        const g = studentGradeOf(result?.overall_score);

        const cheer = encouragementOf(result?.overall_score);

        const otherExams = remainingExams.filter((e) => e.exam_token !== examToken);

        return (

            <Sheet wide>

                <Panel className="p-6 text-center sm:p-10">

                    <p className="text-sm text-ink-3">

                        {multi ? l(`سؤال ${currentQIndex + 1} من ${allQuestions.length}`, `Question ${currentQIndex + 1} of ${allQuestions.length}`) : l("الامتحان", "Exam")}

                    </p>

                    {!hasNext && question?.khokha_enabled && <PeachVideo cue={{clip:availableClip("exam_finished_alt", "exam_finished"),serial:0}} className="mx-auto h-24" />}
                    <DrawnCheck className="mx-auto mt-3 size-14 text-pass" />

                    <h1 className="mt-3 text-2xl font-bold">{l("إجابتك اتسلّمت", "Your answer is in")}</h1>

                    {grading && grading.status === "completed" && !result && (
                        <p className="mx-auto mt-5 max-w-sm rounded-xl border border-rule bg-sheet-2 px-4 py-3 text-ink-2" role="status">
                            {l("تم تصحيح الإجابة، في انتظار نشر النتائج من المحاضر.", "Your answer has been graded; waiting for your lecturer to publish the results.")}
                        </p>
                    )}

                    {grading && grading.status !== "completed" && (
                        <div className="mx-auto mt-5 max-w-sm" role="status" aria-live="polite">
                            {grading.status === "failed" ? (
                                <Alert tone="warn">
                                    {l("التصحيح الآلي ماكملش. إجابتك محفوظة، والمحاضر يقدر يعيد تصحيحها.", "Automatic grading didn't finish. Your answer is saved and your lecturer can have it graded again.")}
                                </Alert>
                            ) : (
                                <>
                                    <LogoMark size={40} className="mx-auto animate-pulse" />
                                    <p className="mt-3 font-semibold">
                                        {grading.status === "processing"
                                            ? l("جاري تصحيح إجابتك", "Grading your answer")
                                            : grading.attempts > 0
                                                ? l("حصلت مشكلة مؤقتة في التصحيح، وهنعيد المحاولة لوحدنا", "Grading hit a temporary problem; it will be retried automatically")
                                                : l("إجابتك في انتظار التصحيح", "Your answer is waiting to be graded")}
                                    </p>
                                    {grading.status === "queued" && grading.queueAhead != null && grading.queueAhead > 0 && (
                                        <p className="mt-1 text-sm text-ink-2">
                                            {l(`قبلك ${grading.queueAhead} إجابة في الطابور`, `${grading.queueAhead} answers ahead of yours`)}
                                        </p>
                                    )}
                                    <p className="mt-2 text-sm text-ink-3">
                                        {sessionLost
                                            ? t("exam.sessionExpired")
                                            : grading.unreachable
                                                ? l("بنحاول نوصل للسيرفر... إجابتك محفوظة.", "Trying to reach the server... your answer is saved.")
                                                : hasNext
                                                    ? l("تقدر تكمل السؤال اللي بعده دلوقتي؛ النتيجة هتتحفظ لوحدها.", "You can move on to the next question now; the result is saved on its own.")
                                                    : l("تقدر تستنى هنا أو تقفل الصفحة؛ النتيجة هتتحفظ لوحدها.", "You can wait here or close this page; the result is saved on its own.")}
                                    </p>
                                </>
                            )}
                        </div>
                    )}



                    {result && (

                        <>

                            <div className="mt-6 flex flex-col items-center gap-2">

                                <ScoreMark score={result.overall_score} size="xl" animate ink="kind" />

                                {g && <Badge tone={g.tone}>{l(g.ar, g.en)}</Badge>}

                            </div>

                            {cheer && <p className="mx-auto mt-4 max-w-sm text-[1.0625rem] leading-relaxed text-ink-2">{l(cheer.ar, cheer.en)}</p>}

                            <dl className="mt-8 grid grid-cols-3 border-y border-rule py-4">

                                {[

                                    { label: l("المحتوى", "Content"), value: result.nlp_score },

                                    { label: l("الطلاقة", "Fluency"), value: result.speech_score },

                                    { label: l("النزاهة", "Integrity"), value: result.facial_score },

                                ].map((r, i) => (

                                    <div key={r.label} className={cn(i > 0 && "border-s border-rule")}>

                                        <dt className="text-sm text-ink-2">{r.label}</dt>

                                        <dd className="mt-1 font-display text-xl font-semibold tabular">{r.value == null ? "—" : Math.round(r.value)}</dd>

                                    </div>

                                ))}

                            </dl>

                            <p className="mt-3 text-xs text-ink-3">{l("الدرجة = 80% محتوى + 10% طلاقة + 10% نزاهة. الدرجة النهائية بتظهر في «درجاتي» بعد مراجعة المحاضر.", "Grade = 80% content + 10% fluency + 10% integrity. The final grade appears in My grades after your lecturer reviews it.")}</p>



                            {result.transcript && (

                                <details className="mt-6 text-start">

                                    <summary className="cursor-pointer text-sm font-semibold text-pen">{l("إجابتك كما سمعناها", "Your answer as we heard it")}</summary>

                                    <blockquote className="mt-3 border-s-[3px] border-pen/50 bg-sheet-2 px-4 py-3 leading-loose" dir="auto">{result.transcript}</blockquote>

                                </details>

                            )}

                        </>

                    )}



                    <div className="mt-8 flex flex-col gap-2">

                        {hasNext ? (

                            <Button size="lg" onClick={goToNextQuestion}>

                                {l(`السؤال التالي (${allQuestions.length - currentQIndex - 1} متبقي)`, `Next question (${allQuestions.length - currentQIndex - 1} left)`)}

                            </Button>

                        ) : otherExams.length > 0 ? (

                            <>

                                <Button size="lg" onClick={() => { forgetPendingGrading(); goToNextExam(); }}>{l("الامتحان التالي", "Next exam")}</Button>

                                <Button variant="ghost" onClick={() => { forgetPendingGrading(); navigate("/dashboard"); }}>{l("الرجوع للوحة التحكم", "Back to dashboard")}</Button>

                            </>

                        ) : (

                            <Button size="lg" onClick={() => { forgetPendingGrading(); navigate("/dashboard"); }}>{l("الرجوع للوحة التحكم", "Back to dashboard")}</Button>

                        )}

                    </div>

                </Panel>

            </Sheet>

        );

    }



    // ═══════════════════════════════════════════════════════════════════════════

    //  Main exam screen: preview + recording

    //  (video element is always mounted here so the ref is always valid)

    // ═══════════════════════════════════════════════════════════════════════════

    const recording = phase === "recording";

    const activeAlerts = import.meta.env.DEV

        ? (["gaze_left", "gaze_right", "gaze_up", "gaze_down", "no_face", "face_mismatch", "phone_detected", "book_detected"] as const)

            .map((k) => [k, antiCheatAlertsRef.current[k] || 0] as const).filter(([, v]) => v > 0)

        : [];



    return (

        <div className="relative isolate flex min-h-dvh flex-col bg-paper">

            <CalmBackdrop />

            {/* Sticky bar over scrolling content. avoid-ai-design-ignore: K3 */}

            <header className="sticky top-0 z-20 border-b border-rule bg-sheet/90 backdrop-blur">

                <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">

                    <LogoMark size={26} className="sm:hidden" />

                    <Logo height={20} className="max-sm:hidden" title="OralIQ" />

                    {multi && (

                        <ol className="flex items-center gap-1.5" aria-label={l(`سؤال ${currentQIndex + 1} من ${allQuestions.length}`, `Question ${currentQIndex + 1} of ${allQuestions.length}`)}>

                            {allQuestions.map((q, i) => (

                                <li key={q.id} aria-current={i === currentQIndex ? "step" : undefined}

                                    className={cn("h-1.5 rounded-full transition-all", i === currentQIndex ? "w-6 bg-pen" : i < currentQIndex ? "w-3 bg-pen/40" : "w-3 bg-rule-strong")} />

                            ))}

                        </ol>

                    )}

                    <div className="ms-auto flex items-center gap-4">

                        {recording ? (

                            <span role="timer" aria-live="off" className={cn("flex items-center gap-2 font-display text-xl font-semibold tabular ltr", lowTime ? "text-sun" : "text-ink")}>

                                <span className="relative flex size-2.5">

                                    <span className="absolute inset-0 rounded-full bg-mark motion-safe:animate-[oiq-pulse-ring_1.4s_ease-out_infinite]" />

                                    <span className="relative size-2.5 rounded-full bg-mark" />

                                </span>

                                {mmss(timeLeft)}

                            </span>

                        ) : (

                            <span className="text-sm text-ink-2">{question ? `${l("الوقت", "Time")}: ${countOf(lang, Math.round(question.timeLimit / 60), NOUNS.minute)}` : null}</span>

                        )}

                        <span className="hidden max-w-40 truncate text-sm text-ink-3 md:inline">{studentName}</span>

                    </div>

                </div>

                {recording && (

                    <div className="h-1 bg-rule" aria-hidden>

                        <div className={cn("h-full transition-[width] duration-1000 ease-linear", lowTime ? "bg-sun" : "bg-pen")} style={{ width: `${Math.min(100, progress * 100)}%` }} />

                    </div>

                )}

            </header>



            <main className="mx-auto grid w-full max-w-6xl flex-1 content-start gap-3 px-3 py-3 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(300px,400px)] lg:gap-10 lg:py-10">

                {!recording && <div className="lg:col-span-2"><ExamPrivacyNotice compact khokhaEnabled={question?.khokha_enabled} /></div>}

                {/* ── Camera ── */}

                <section className={cn("grid items-center gap-2 lg:order-2 lg:self-start", question?.khokha_enabled ? "grid-cols-2" : "grid-cols-1")} aria-label={l("الكاميرا", "Camera")}>
                    {question?.khokha_enabled && <PeachVideo cue={cue} ended={clipEnded} playing={() => { if (!stopping.current) setCapture("avatar"); }} unavailable={() => { setCapture("side"); setVoiceHint(l("المتصفح موقف صوت خوخة. اضغط «تشغيل صوت خوخة»؛ الكاميرا شغّالة وتسجيل الإجابة يفضل متوقف لحد ما تقول «عاوز أكمل السؤال».", "Tap Enable Khokha audio. Camera stays on. Answer recording stays paused until you explicitly ask to resume.")); front(); }} zoom={1.35} className="h-[clamp(180px,28dvh,260px)] w-full lg:h-72" />}
                    {coveredFace && <EyeVisibilityMonitor videoRef={videoRef} examToken={examToken || ""} active={recording} />}

                    <div className={cn(

                        "relative mx-auto h-[clamp(180px,28dvh,260px)] w-full lg:h-72 overflow-hidden rounded-[var(--radius-panel)] bg-black ring-2 transition-[max-width] duration-300",

                        // On phones, shrink the camera while answering so the question fits on screen —

                        // scrolling down to read it would itself register as looking down.

                        "max-w-[420px]",

                        liveAlert ? "ring-warn" : "ring-rule",

                    )}>

                        <video ref={videoRef} muted playsInline className={cn("size-full -scale-x-100 object-cover", !stream && "hidden")} />

                        <canvas ref={canvasRef} width={440} height={440} className="pointer-events-none absolute inset-0 size-full -scale-x-100" />



                        {!stream && <div className="flex size-full items-center justify-center text-ink-3"><Camera className="size-10" aria-hidden /></div>}



                        {/* Framing guide while calibrating */}

                        {phase === "preview" && stream && (

                            <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden>

                                <div className="h-[62%] w-[46%] rounded-[50%] border-2 border-dashed border-white/70" />

                            </div>

                        )}



                        {recording && (

                            <span className="absolute start-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-mark px-2.5 py-1 text-xs font-bold text-white">

                                <span className="size-1.5 rounded-full bg-white motion-safe:animate-pulse" />{paused ? l("الإجابة متوقفة", "Answer paused") : l("تسجيل", "REC")}

                            </span>

                        )}



                        <div aria-live="assertive" className="absolute inset-x-3 bottom-3 flex justify-center">

                            {liveAlert && (

                                <span className="flex items-center gap-2 rounded-full bg-sheet px-4 py-2 text-sm font-semibold text-warn shadow-pop animate-[oiq-pop-in_160ms_ease-out]">

                                    <span className="size-2 rounded-full bg-warn" aria-hidden />

                                    {alertText(liveAlert)}

                                </span>

                            )}

                        </div>

                    </div>

                    <p className={cn("text-center text-xs text-ink-3", question?.khokha_enabled && "col-span-2")}>

                        {phase === "preview"

                            ? l("خلي وشك جوه الدائرة وبص للشاشة.", "Keep your face inside the oval and look at the screen.")

                            : l("الكاميرا بتتأكد إن انت اللي بتجاوب.", "The camera confirms it's you answering.")}

                    </p>

                    {activeAlerts.length > 0 && (

                        <p className="mx-auto mt-2 flex max-w-[420px] flex-wrap justify-center gap-1.5 text-xs text-ink-3 ltr" title="DEV only">

                            {activeAlerts.map(([k, v]) => <span key={k} className="rounded bg-sheet-2 px-1.5 py-0.5">{k.replace("gaze_", "")} {v.toFixed(1)}s</span>)}

                        </p>

                    )}

                </section>



                {/* ── Question sheet ── */}

                <section className="lg:order-1">

                    <Panel className="overflow-hidden">

                        <div className="flex items-center justify-between gap-3 border-b border-rule px-5 py-3 text-sm text-ink-2 sm:px-7">

                            <span>{multi ? l(`سؤال ${currentQIndex + 1} من ${allQuestions.length}`, `Question ${currentQIndex + 1} of ${allQuestions.length}`) : l("السؤال", "Question")}</span>

                            {question && <span className="tabular">{countOf(lang, Math.round(question.timeLimit / 60), NOUNS.minute)}</span>}

                        </div>



                        <div

                            className="max-h-[32dvh] overflow-auto px-4 py-3 sm:px-7"

                            // Ruled like an answer booklet; rule spacing = the heading's 3rem line height

                            style={recording ? { backgroundImage: "repeating-linear-gradient(to bottom, transparent 0, transparent calc(3rem - 1px), var(--rule) calc(3rem - 1px), var(--rule) 3rem)", backgroundPositionY: "2rem" } : undefined}

                        >

                            {recording && paused && question?.khokha_enabled ? <p role="status">{l("تسجيل إجابتك متوقف والكاميرا شغّالة. استنى خوخة تخلص كلامها، وقول «عاوز أكمل السؤال». الكلام هنا مش بيتسجّل ضمن الإجابة.", "Answer recording is paused; the camera stays on. Wait until Khokha finishes, then say I want to continue. Side dialogue is excluded from your answer.")}</p> : recording && question ? (

                                <h1 className="text-[1.375rem] font-semibold leading-[3rem] sm:text-[1.75rem]" dir="auto">{question.text}</h1>

                            ) : (

                                <div>

                                    <h1 className="text-xl font-semibold">{l("خد راحتك، السؤال لسه مظهرش", "Take your time, the question isn't showing yet")}</h1>

                                    <p className="mt-2 text-ink-2">

                                        {question?.khokha_enabled
                                            ? l("ظبّط قعدتك والإضاءة. بعد ترحيب خوخة قول «جاهز» أو «جهّزي السؤال». السؤال هيظهر والوقت هيبدأ. تقدر تستخدم زر «ابدأ الإجابة» كمان.",
                                                "After the welcome, say ready to show the question and start the timer, or press Start answering.")
                                            : l("ظبّط قعدتك والإضاءة، وبعدين اضغط «ابدأ الإجابة». السؤال والوقت هيظهروا ساعتها.",
                                                "Settle in and adjust the lighting, then press Start answering to show the question and begin the timer.")}

                                    </p>

                                    <p className="mt-3 text-sm text-ink-3">

                                        {l("نصيحة: فكّر ثانيتين قبل ما تتكلم، ده طبيعي وماحدش بيحسبه عليك.", "Tip: pausing a moment to think before you speak is normal. Nobody holds it against you.")}

                                    </p>

                                </div>

                            )}

                        </div>



                        <div className="border-t border-rule px-5 py-4 sm:px-7">

                            <div className="flex items-center gap-3">

                                <Mic className={cn("size-5 shrink-0", recording ? "text-pen" : "text-ink-3")} aria-hidden />

                                <LiveWaveform stream={stream} active={recording} label={l("مستوى صوت الميكروفون", "Microphone level")} />

                            </div>

                            <p className="mt-1 text-xs text-ink-3">

                                {recording

                                    ? l("لو الخطوط مش بتتحرك وانت بتتكلم، قرّب من الميكروفون.", "If the bars don't move while you speak, get closer to the mic.")

                                    : l("صوتك هيتسجّل بس بعد ما تبدأ الإجابة.", "Your voice is only recorded once you start answering.")}

                            </p>

                        </div>

                    </Panel>



                    {errorMsg && <Alert tone="error" className="mt-4">{errorMsg}</Alert>}



                    <div className="sticky bottom-4 mt-6 lg:static">

                        {phase === "preview" && (

                            <Button size="lg" className="h-14 w-full text-lg shadow-pop lg:shadow-none" onClick={startRecording} disabled={admittingExam}>

                                <Mic className="size-5" aria-hidden />{l("ابدأ الإجابة", "Start answering")}

                            </Button>

                        )}

                        {recording && (

                            <Button size="lg" className="h-14 w-full bg-ink text-lg text-paper shadow-pop hover:bg-ink/90 lg:shadow-none" onClick={() => void stopAndSubmit(!multi || currentQIndex + 1 === allQuestions.length)}>

                                <Square className="size-4 fill-current" aria-hidden />{currentQIndex + 1 < allQuestions.length ? l("سلّم إجابة السؤال", "Submit this answer") : l("إنهاء الامتحان وتسليم الإجابة", "Finish exam and submit")}

                            </Button>

                        )}

                        {recording && currentQIndex + 1 < allQuestions.length && <Button variant="secondary" className="mt-2 w-full" onClick={() => void stopAndSubmit(true)}>{l("إنهاء الامتحان باللي جاوبته", "Finish the exam with my answers so far")}</Button>}
                        {voiceHint && <p role="status" className="text-sm">{voiceHint}</p>}
                    </div>

                </section>

            </main>

        </div>

    );

}



/** Centered single-sheet layout for the non-camera phases (module-level so inputs keep focus). */

function Sheet({ children, wide = false, size }: { children: React.ReactNode; wide?: boolean; size?: "xl" }) {

    return (

        <div className="relative isolate flex min-h-dvh flex-col bg-paper">

            <CalmBackdrop />

            <header className="flex h-16 items-center justify-between px-5 sm:px-8">

                <Logo height={22} title="OralIQ" />

                <div className="flex items-center gap-1"><LanguageToggle compact /><ThemeToggle /></div>

            </header>

            <main className={cn("mx-auto flex w-full flex-1 flex-col justify-center px-4 pb-16", size === "xl" ? "max-w-4xl" : wide ? "max-w-xl" : "max-w-md")}>

                {children}

            </main>

        </div>

    );

}



/** Soft, still light behind the exam screens: warmer than a blank page, never moving. */

function CalmBackdrop() {

    return (

        <div

            className="pointer-events-none fixed inset-0 -z-10"

            style={{

                backgroundImage:

                    "radial-gradient(40% 45% at 85% 5%, color-mix(in oklab, var(--pen) 9%, transparent), transparent 70%), radial-gradient(35% 40% at 5% 95%, color-mix(in oklab, var(--sun) 9%, transparent), transparent 70%), radial-gradient(30% 35% at 10% 10%, color-mix(in oklab, var(--teal) 6%, transparent), transparent 70%)",

            }}

            aria-hidden

        />

    );

}
