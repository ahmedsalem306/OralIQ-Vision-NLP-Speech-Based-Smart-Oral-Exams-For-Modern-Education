import { useEffect, useState } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import api from "../lib/api";
import { getApiErrorMessage } from "../lib/apiErrors";
import { useI18n } from "../i18n";
import { PageLoader } from "../components/PageLoader";
import { Button } from "../components/ui/button";
import { Alert } from "../components/ui/feedback";
import { Panel } from "../components/ui/panel";

/**
 * ExamInvite — handles the shared exam link.
 * Saves the invitation in the student's account before opening the exam.
 */
export default function ExamInvite() {
    const { token } = useParams<{ token: string }>();
    const navigate = useNavigate();
    const { l } = useI18n();
    const [error, setError] = useState("");
    const [wrongRole, setWrongRole] = useState(false);
    const [retry, setRetry] = useState(0);
    const redirect = `/exam/${encodeURIComponent(token || "")}`;

    useEffect(() => {
        let cancelled = false;

        if (token) {
            // Save pending exam token so the exam room can pick it up
            localStorage.setItem("pendingExamToken", token);
        }

        const resolveInvite = async () => {
            setError(""); setWrongRole(false);
            if (!token) { setError(l("رابط الامتحان ناقص.", "The exam link is incomplete.")); return; }
            const authToken = localStorage.getItem("token");
            if (!authToken) {
                navigate(`/login?redirect=${encodeURIComponent(redirect)}`, { replace: true });
                return;
            }

            try {
                const { data } = await api.get("/users/me");
                if (cancelled) return;

                if (data?.role === "student") {
                    const accepted = await api.post(`/exams/invitations/${encodeURIComponent(token)}/accept`);
                    if (cancelled) return;
                    localStorage.setItem("pendingExamToken", accepted.data.exam_token);
                    navigate(`/exam/start?token=${encodeURIComponent(accepted.data.exam_token)}`, { replace: true });
                    return;
                }

                setWrongRole(true);
                setError(l("الرابط مخصص للطالب. حسابك الحالي حساب محاضر؛ افتحه بحساب طالب للتقديم.", "This link is for students. Use a student account to take the exam."));
            } catch (failure) {
                if (!cancelled) setError(getApiErrorMessage(failure, l("تعذر استقبال رابط الامتحان. حاول تاني.", "Couldn't receive the exam invitation. Please retry.")));
            }
        };

        resolveInvite();
        return () => { cancelled = true; };
    }, [token, redirect, navigate, l, retry]);

    // Brief loading state while redirecting
    if (!error) return <PageLoader fullscreen />;
    return <main className="mx-auto max-w-xl px-5 py-16" dir="auto">
        <Panel className="space-y-5 p-6">
            <Alert tone="warning">{error}</Alert>
            {wrongRole ? <Button onClick={() => {
                localStorage.removeItem("token");
                navigate(`/login?redirect=${encodeURIComponent(redirect)}`, { replace: true });
            }}>{l("الدخول بحساب طالب آخر", "Sign in with a student account")}</Button>
                : <Button onClick={() => setRetry(value => value + 1)}>{l("حاول تاني", "Try again")}</Button>}
            <Link className="block underline" to="/dashboard">{l("الرجوع للوحة التحكم", "Back to dashboard")}</Link>
        </Panel>
    </main>;
}
