"use client";

import Link from "next/link";
import { MathJaxContext } from "better-react-mathjax";
import { useEffect, useState } from "react";
import { apiGet } from "@/lib/api";
import type { QuestionOption } from "@/lib/types";
import { MediaImageGroup } from "@/components/common/QuestionMediaLayout";
import { OptionContent, QuestionContent } from "@/components/common/MathText";
import {
    SlimPageHeader,
    getSlimHeaderPillStyle,
    slimHeaderPillClassName,
} from "@/components/common/SlimPageHeader";
import { ThemeIconToggle } from "@/components/home/ThemeIconToggle";
import { formatDateTimeIST } from "@/lib/time";
import { QuestionReportFilterBar, type QuestionFilterValue } from "@/components/report/QuestionReportFilterBar";
import { areReportAssetsReady, preloadReportAssets, prepareReportForPrint } from "@/lib/report-print";
import { ReportedIssues, type ReportedIssue } from "@/components/report/ReportedIssues";
import { ReportQuestionEditorButton } from "@/components/admin/ReportQuestionEditorButton";

const mathjaxConfig = {
    options: {
        enableExplorer: false,
        enableExplorerHelp: false,
        a11y: { explorer: false },
    },
    chtml: {
        displayOverflow: "scroll",
        linebreaks: { inline: true, width: "100%" },
    },
    loader: { load: ["[tex]/mhchem"] },
    tex: {
        packages: { "[+]": ["mhchem"] },
        inlineMath: [["$", "$"], ["\\(", "\\)"]],
        displayMath: [["$$", "$$"], ["\\[", "\\]"]],
    },
} as const;

type ReportPayload = {
    attempt: {
        id: string;
        studentId: string;
        studentName: string | null;
        status: string;
        score: number | null;
        startTimestamp: string;
        endTimestamp: string | null;
        test: { id: string; title: string; totalDurationMinutes: number };
    };
    analytics: {
        subjectSummary: Record<
            string,
            {
                totalTimeSeconds: number;
                correct: number;
                incorrect: number;
                unattempted: number;
                netScore: number;
                netNegative: number;
            }
        >;
        totalTimeSeconds: number;
        timeOnCorrectSeconds: number;
        timeOnIncorrectSeconds: number;
        timeOnUnattemptedSeconds: number;
        perQuestion: Array<{
            questionId: string;
            subject: string;
            topicName: string;
            questionText: string;
            imageUrls: string[] | null;
            imageSvg: string | null;
            options: QuestionOption[];
            markingSchemeType: string;
            selectedAnswer: unknown;
            correctAnswer: unknown;
            timeSpentSeconds: number;
            attempted: boolean;
            correct: boolean;
            paletteStatus: string;
            marks: number;
            issueReports: ReportedIssue[];
        }>;
    };
};

function sleep(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableApiError(msg: string): boolean {
    return (
        /^404\b|^408\b|^425\b|^429\b|^500\b|^502\b|^503\b|^504\b/.test(msg) ||
        /failed to fetch|networkerror|load failed|network request failed/i.test(msg)
    );
}

function isNullLikeToken(s: string): boolean {
    const v = s.trim().toLowerCase();
    return v === "" || v === "null" || v === "none" || v === "na" || v === "n/a" || v === "-";
}

function splitUrlList(raw: string): string[] {
    return raw
        .split(/\r?\n|,|;/g)
        .map((s) => s.trim())
        .filter((s) => !isNullLikeToken(s));
}

function fmt(s: number) {
    const mm = Math.floor(s / 60);
    const ss = s % 60;
    return `${mm}m ${ss}s`;
}

function fmtCompact(s: number) {
    const mm = Math.floor(s / 60);
    const ss = s % 60;
    return mm > 0 ? `${mm}m ${ss}s` : `${ss}s`;
}

function formatAnswer(value: unknown): string {
    if (value == null) return "—";
    if (Array.isArray(value)) return value.map(String).join(", ");
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
        const s = String(value);
        return s.trim() ? s : "—";
    }
    try {
        return JSON.stringify(value);
    } catch {
        return String(value);
    }
}

function answerToOptionKeys(value: unknown): string[] {
    if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
    if (typeof value === "string") {
        const answer = value.trim();
        return answer ? answer.split(/[\s,;]+/).filter(Boolean) : [];
    }
    if (typeof value === "number") return [String(value)];
    return [];
}

export function AttemptReportClient({
    attemptId,
    adminMode = false,
    isAdmin = false,
}: {
    attemptId: string;
    adminMode?: boolean;
    isAdmin?: boolean;
}) {
    const studentHomeHref = isAdmin ? "/?view=student" : "/";
    const [data, setData] = useState<ReportPayload | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [redirecting, setRedirecting] = useState(false);
    const [attemptNo, setAttemptNo] = useState(0);
    const [exporting, setExporting] = useState(false);
    const [mobilePdfReady, setMobilePdfReady] = useState(false);
    const [exportMsg, setExportMsg] = useState<string | null>(null);
    const [questionFilter, setQuestionFilter] = useState<QuestionFilterValue>("all");
    const [subjectFilter, setSubjectFilter] = useState<string>("all");
    const reportApiPath = `/api/attempts/${attemptId}/report${adminMode ? "?adminMode=true" : ""}`;

    // Pre-warm report images after data loads so tapping Export PDF on mobile can trigger window.print() synchronously.
    useEffect(() => {
        if (!data) return;
        const timer = window.setTimeout(() => {
            preloadReportAssets(".report-print-root");
        }, 300);
        return () => window.clearTimeout(timer);
    }, [data, questionFilter, subjectFilter]);

    // Clear the mobile fallback banner as soon as the browser print dialog actually opens.
    useEffect(() => {
        const onBeforePrint = () => {
            setMobilePdfReady(false);
            setExportMsg("Print dialog opened. Choose Save as PDF.");
        };
        window.addEventListener("beforeprint", onBeforePrint);
        return () => window.removeEventListener("beforeprint", onBeforePrint);
    }, []);

    const matchesStatusFilter = (question: ReportPayload["analytics"]["perQuestion"][number], filter: QuestionFilterValue) => {
        const incorrect = question.attempted && !question.correct;
        const unattempted = !question.attempted;
        const over4Minutes = question.timeSpentSeconds > 240;
        if (filter === "incorrect") return incorrect;
        if (filter === "unattempted") return unattempted;
        if (filter === "over4") return over4Minutes;
        if (filter === "incorrect-over4") return incorrect && over4Minutes;
        return true;
    };

    const allQuestions = data?.analytics.perQuestion ?? [];
    const orderedSubjectNames = Array.from(new Set(allQuestions.map((q) => q.subject)));
    const subjectFilterOptions = orderedSubjectNames.map((name) => ({
        name,
        count: allQuestions.filter((q) => q.subject === name && matchesStatusFilter(q, questionFilter)).length,
    }));

    const questionsInSelectedSubject = subjectFilter === "all"
        ? allQuestions
        : allQuestions.filter((q) => q.subject === subjectFilter);

    const filteredQuestions = allQuestions
        .map((question, index) => ({ question, index }))
        .filter(({ question }) => (
            (subjectFilter === "all" || question.subject === subjectFilter) &&
            matchesStatusFilter(question, questionFilter)
        ));

    const questionFilterCounts: Record<QuestionFilterValue, number> = {
        all: questionsInSelectedSubject.length,
        incorrect: questionsInSelectedSubject.filter((question) => question.attempted && !question.correct).length,
        unattempted: questionsInSelectedSubject.filter((question) => !question.attempted).length,
        over4: questionsInSelectedSubject.filter((question) => question.timeSpentSeconds > 240).length,
        "incorrect-over4": questionsInSelectedSubject.filter(
            (question) => question.attempted && !question.correct && question.timeSpentSeconds > 240,
        ).length,
    };

    useEffect(() => {
        let cancelled = false;
        let intervalId: ReturnType<typeof setInterval> | null = null;

        const applyReportData = (res: ReportPayload) => {
            setData(res);
            setError(null);
        };

        const fetchLatest = async () => {
            const res = await apiGet<ReportPayload>(reportApiPath);
            if (cancelled) return;
            applyReportData(res);
            if (res.attempt.status !== "IN_PROGRESS" && intervalId) {
                clearInterval(intervalId);
                intervalId = null;
            }
        };

        (async () => {
            const maxAttempts = 12;

            for (let i = 0; i < maxAttempts; i += 1) {
                if (cancelled) return;
                setAttemptNo(i + 1);

                try {
                    const res = await apiGet<ReportPayload>(reportApiPath);
                    if (!cancelled) {
                        applyReportData(res);
                        if (res.attempt.status === "IN_PROGRESS") {
                            intervalId = setInterval(() => {
                                void fetchLatest().catch((e) => {
                                    const msg = e instanceof Error ? e.message : "Failed to refresh report";
                                    if (msg.startsWith("401")) {
                                        setRedirecting(true);
                                        window.location.href = "/login";
                                    }
                                });
                            }, 5000);
                        }
                    }
                    return;
                } catch (e) {
                    const msg = e instanceof Error ? e.message : "Failed to load report";
                    if (msg.startsWith("401")) {
                        setRedirecting(true);
                        window.location.href = "/login";
                        return;
                    }

                    if (!isRetryableApiError(msg)) {
                        setError(msg);
                        return;
                    }

                    if (i === maxAttempts - 1) {
                        setError("Report is still being generated. Please reload in a few seconds.");
                        return;
                    }

                    await sleep(500 + i * 300);
                }
            }
        })();
        return () => {
            cancelled = true;
            if (intervalId) clearInterval(intervalId);
        };
    }, [attemptId, adminMode, reportApiPath]);

    if (error) {
        const fallbackHref = adminMode ? "/admin" : studentHomeHref;
        const fallbackLabel = adminMode ? "← Back to Admin" : "← Back to Home";
        return (
            <div className="min-h-screen flex flex-col items-center justify-center gap-4 px-4 text-center">
                <div className="max-w-md rounded-2xl border p-5" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                    <div className="text-base font-semibold">Could not load report</div>
                    <div className="mt-1 text-sm text-red-500">{error}</div>
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                        <button
                            type="button"
                            onClick={() => window.location.reload()}
                            className={slimHeaderPillClassName}
                            style={getSlimHeaderPillStyle("accent")}
                        >
                            Retry
                        </button>
                        <Link
                            href={fallbackHref}
                            className={slimHeaderPillClassName}
                            style={getSlimHeaderPillStyle()}
                        >
                            {fallbackLabel}
                        </Link>
                    </div>
                </div>
            </div>
        );
    }

    if (!data) {
        return (
            <div className="min-h-screen flex items-center justify-center">
                <div className="text-sm opacity-70">
                    {redirecting ? "Redirecting…" : `Generating report… (${attemptNo}/12)`}
                </div>
            </div>
        );
    }

    const subjects = Object.entries(data.analytics.subjectSummary);
    const totalQuestions = data.analytics.perQuestion.length;
    const attemptedCount = data.analytics.perQuestion.filter((q) => q.attempted).length;
    const correctCount = data.analytics.perQuestion.filter((q) => q.correct).length;
    const incorrectCount = Math.max(0, attemptedCount - correctCount);
    const progressPercent = totalQuestions > 0 ? Math.round((attemptedCount / totalQuestions) * 100) : 0;

    function triggerPrintNow() {
        setMobilePdfReady(false);
        setExportMsg("Opening print dialog… Choose Save as PDF.");
        window.print();
    }

    async function exportReportPdf() {
        if (exporting) return;
        if (!data) return;

        // If already prepared (or assets are already loaded in DOM), call window.print() synchronously
        // so mobile Safari / Chrome preserve the user tap gesture and open the Save-as-PDF dialog immediately.
        if (mobilePdfReady || areReportAssetsReady(".report-print-root")) {
            triggerPrintNow();
            return;
        }

        const startedAt = Date.now();
        setExporting(true);
        setExportMsg("Preparing PDF: loading report images and math…");
        try {
            await prepareReportForPrint(".report-print-root");
            const elapsedMs = Date.now() - startedAt;
            const isMobile = window.matchMedia("(max-width: 767px), (pointer: coarse)").matches;

            if (!isMobile || elapsedMs < 1200) {
                let beforePrintFired = false;
                const markOpened = () => {
                    beforePrintFired = true;
                };
                window.addEventListener("beforeprint", markOpened, { once: true });
                window.print();
                window.setTimeout(() => {
                    window.removeEventListener("beforeprint", markOpened);
                    if (isMobile && !beforePrintFired) {
                        setMobilePdfReady(true);
                        setExportMsg("PDF is ready. Tap Open PDF below to show your phone's Save as PDF dialog.");
                    }
                }, 400);
                setExportMsg("Print dialog opened. Choose Save as PDF.");
                return;
            }

            // If preparation took longer than a mobile browser's user-gesture window, offer a 1-tap synchronous print button.
            setMobilePdfReady(true);
            setExportMsg("PDF is ready. Tap Open PDF to show your phone's Save as PDF dialog.");
        } catch {
            setMobilePdfReady(true);
            setExportMsg("Tap Open PDF to open print options and Save as PDF.");
        } finally {
            setExporting(false);
        }
    }

    const adminAttemptsHref = `/admin/candidate/${data.attempt.studentId}/test/${data.attempt.test.id}`;
    const adminCandidateHref = `/admin/candidate/${data.attempt.studentId}`;
    const adminPaperHref = `/admin/paper/${data.attempt.test.id}`;
    const adminConsolidatedHref = `/admin/consolidated?testId=${encodeURIComponent(data.attempt.test.id)}&attemptIds=${encodeURIComponent(data.attempt.id)}`;

    return (
        <MathJaxContext config={mathjaxConfig}>
            <div className="report-print-root min-h-screen min-w-0 w-full flex flex-col">
                <SlimPageHeader
                    badgeLabel={adminMode ? "A" : "R"}
                    title={adminMode ? "Admin Attempt Report" : "Attempt Report"}
                    subtitle={adminMode ? "Inspect candidate performance, timing, and questions." : "Review performance and timing."}
                    actions={
                        <>
                            {adminMode ? (
                                <>
                                    <Link
                                        href={adminAttemptsHref}
                                        className={slimHeaderPillClassName}
                                        style={getSlimHeaderPillStyle()}
                                    >
                                        ← Attempts
                                    </Link>
                                    <Link
                                        href={adminCandidateHref}
                                        className={slimHeaderPillClassName}
                                        style={getSlimHeaderPillStyle("ghost")}
                                    >
                                        Candidate
                                    </Link>
                                    <Link
                                        href={adminPaperHref}
                                        className={slimHeaderPillClassName}
                                        style={getSlimHeaderPillStyle("ghost")}
                                    >
                                        Open paper
                                    </Link>
                                    <Link
                                        href={adminConsolidatedHref}
                                        className={slimHeaderPillClassName}
                                        style={getSlimHeaderPillStyle("ghost")}
                                    >
                                        Consolidated
                                    </Link>
                                    <Link
                                        href="/admin"
                                        className={slimHeaderPillClassName}
                                        style={getSlimHeaderPillStyle("ghost")}
                                    >
                                        Admin
                                    </Link>
                                </>
                            ) : (
                                <>
                                    <Link
                                        href={`/test/${data.attempt.test.id}/history`}
                                        className={slimHeaderPillClassName}
                                        style={getSlimHeaderPillStyle()}
                                    >
                                        ← History
                                    </Link>
                                    <Link
                                        href={`/test/${data.attempt.test.id}`}
                                        className={slimHeaderPillClassName}
                                        style={getSlimHeaderPillStyle("ghost")}
                                    >
                                        Retake paper
                                    </Link>
                                    <Link
                                        href={studentHomeHref}
                                        className={slimHeaderPillClassName}
                                        style={getSlimHeaderPillStyle("ghost")}
                                    >
                                        Home
                                    </Link>
                                    {isAdmin ? (
                                        <Link
                                            href="/admin"
                                            className={slimHeaderPillClassName}
                                            style={getSlimHeaderPillStyle("ghost")}
                                        >
                                            Admin
                                        </Link>
                                    ) : null}
                                </>
                            )}
                            <ThemeIconToggle />
                            <button
                                type="button"
                                className={slimHeaderPillClassName}
                                style={getSlimHeaderPillStyle("accent")}
                                onClick={exportReportPdf}
                                disabled={exporting}
                            >
                                {exporting ? "Preparing…" : mobilePdfReady ? "Open PDF" : "Export PDF"}
                            </button>
                        </>
                    }
                />

                <main className="mx-auto box-border w-full min-w-0 max-w-5xl px-3 pt-5 pb-12 sm:px-4 sm:pt-8 sm:pb-16">
                    <section className="w-full min-w-0 rounded-2xl border p-3 sm:p-6" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                        <nav aria-label="Breadcrumb" className="report-print-controls mb-2 flex flex-wrap items-center gap-1.5 text-xs opacity-70">
                            {adminMode ? (
                                <>
                                    <Link href="/admin" className="hover:underline">Candidates</Link>
                                    <span aria-hidden="true">/</span>
                                    <Link href={adminCandidateHref} className="hover:underline">{data.attempt.studentName ?? "Candidate"}</Link>
                                    <span aria-hidden="true">/</span>
                                    <Link href={adminAttemptsHref} className="hover:underline truncate max-w-[16rem]">{data.attempt.test.title}</Link>
                                    <span aria-hidden="true">/</span>
                                    <span className="font-medium opacity-100">Report</span>
                                </>
                            ) : (
                                <>
                                    <Link href={studentHomeHref} className="hover:underline">Home</Link>
                                    <span aria-hidden="true">/</span>
                                    <Link href={`/test/${data.attempt.test.id}/history`} className="hover:underline truncate max-w-[16rem]">{data.attempt.test.title}</Link>
                                    <span aria-hidden="true">/</span>
                                    <span className="font-medium opacity-100">Report</span>
                                </>
                            )}
                        </nav>
                        <h1 className="text-xl sm:text-2xl font-semibold break-words">{data.attempt.test.title}</h1>
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                            <span className="inline-flex items-center justify-center h-7 rounded-full border px-2.5" style={{ borderColor: "var(--border)", background: "var(--muted)" }}>
                                Attempt {data.attempt.id.slice(0, 8)}
                            </span>
                            <span className="inline-flex items-center justify-center h-7 rounded-full border px-2.5" style={{ borderColor: "var(--border)", background: "var(--muted)" }}>
                                Status {data.attempt.status}
                            </span>
                            <span className="inline-flex items-center justify-center h-7 rounded-full border px-2.5" style={{ borderColor: "var(--border)", background: "var(--muted)" }}>
                                Started {formatDateTimeIST(data.attempt.startTimestamp)} IST
                            </span>
                            <span className="inline-flex items-center justify-center h-7 rounded-full border px-2.5" style={{ borderColor: "var(--border)", background: "var(--muted)" }}>
                                Ended {data.attempt.endTimestamp ? `${formatDateTimeIST(data.attempt.endTimestamp)} IST` : "In progress"}
                            </span>
                        </div>

                        <div className="mt-1 text-xs opacity-60">Student: {data.attempt.studentName ?? "—"}</div>
                        {exportMsg ? <div className="report-export-status mt-1 text-xs opacity-70">{exportMsg}</div> : null}

                        <div className="mt-4 rounded-xl border p-3" style={{ borderColor: "var(--border)", background: "var(--muted)" }}>
                            <div className="text-xs font-medium opacity-75">Overall Progress</div>
                            <div className="mt-2 h-2 w-full rounded-full" style={{ background: "rgba(148, 163, 184, 0.25)" }}>
                                <div
                                    className="h-2 rounded-full"
                                    style={{
                                        width: `${progressPercent}%`,
                                        background: "linear-gradient(135deg, rgba(37,99,235,0.95), rgba(14,165,233,0.9))",
                                    }}
                                />
                            </div>
                            <div className="mt-2 text-xs opacity-70">
                                Attempted {attemptedCount}/{totalQuestions || "-"} · Correct {correctCount} · Incorrect {incorrectCount}
                            </div>
                        </div>
                    </section>

                    <div className="report-summary-stats mt-6 grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-5">
                        <div className="report-score-card rounded-xl border p-4" style={{ borderColor: "rgba(59, 130, 246, 0.5)", background: "rgba(37,99,235,0.16)" }}>
                            <div className="text-xs opacity-70">Score</div>
                            <div className="text-2xl font-semibold">{data.attempt.score ?? "—"}</div>
                        </div>
                        <div className="rounded-xl border p-4" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                            <div className="text-xs opacity-70">Total Time Spent</div>
                            <div className="text-lg font-semibold">{fmt(data.analytics.totalTimeSeconds)}</div>
                        </div>
                        <div className="rounded-xl border p-4" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                            <div className="text-xs opacity-70">Time on Correct</div>
                            <div className="text-lg font-semibold">{fmt(data.analytics.timeOnCorrectSeconds)}</div>
                        </div>
                        <div className="rounded-xl border p-4" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                            <div className="text-xs opacity-70">Time on Incorrect</div>
                            <div className="text-lg font-semibold">{fmt(data.analytics.timeOnIncorrectSeconds)}</div>
                        </div>
                        <div className="rounded-xl border p-4" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                            <div className="text-xs opacity-70">Time on Unattempted</div>
                            <div className="text-lg font-semibold">{fmt(data.analytics.timeOnUnattemptedSeconds)}</div>
                        </div>
                    </div>

                    <div className="mt-8">
                        <div className="report-section-heading flex flex-wrap items-baseline justify-between gap-2">
                            <h2 className="text-lg font-semibold">Section Summary</h2>
                            <span className="report-print-controls text-xs opacity-60">Tap a subject to filter questions below</span>
                        </div>
                        <div className="report-section-summary-grid mt-3 grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                            {subjects.map(([name, s]) => {
                                const isSelected = subjectFilter === name;
                                return (
                                    <button
                                        key={name}
                                        type="button"
                                        onClick={() => {
                                            const next = isSelected ? "all" : name;
                                            setSubjectFilter(next);
                                            if (next !== "all") {
                                                document.getElementById("question-wise-report")?.scrollIntoView({ behavior: "smooth", block: "start" });
                                            }
                                        }}
                                        aria-pressed={isSelected}
                                        className="rounded-lg border p-4 text-left transition-colors ui-click"
                                        style={{
                                            borderColor: isSelected ? "rgba(59, 130, 246, 0.7)" : "var(--border)",
                                            background: isSelected ? "rgba(37, 99, 235, 0.1)" : "var(--card)",
                                        }}
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="font-medium">{name}</div>
                                            {isSelected ? <span className="report-print-controls text-[11px] text-sky-400">Filtered</span> : null}
                                        </div>
                                        <div className="mt-2 text-sm opacity-80">Time: {fmt(s.totalTimeSeconds)}</div>
                                        <div className="text-sm text-emerald-400">Correct: {s.correct}</div>
                                        <div className="text-sm text-red-400">Incorrect: {s.incorrect}</div>
                                        <div className="text-sm opacity-80">Unattempted: {s.unattempted}</div>
                                        <div className="text-sm font-semibold text-emerald-400">Net Score: {s.netScore.toFixed(2)}</div>
                                        <div className="text-sm text-red-400">Net Negative: -{s.netNegative.toFixed(2)}</div>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    <div id="question-wise-report" className="report-questions-section mt-8 min-w-0 scroll-mt-6">
                        <div className="report-section-heading flex min-w-0 flex-col gap-3">
                            <h2 className="text-lg font-semibold">Question-wise Report</h2>
                            <QuestionReportFilterBar
                                value={questionFilter}
                                onChange={setQuestionFilter}
                                filteredCount={filteredQuestions.length}
                                counts={questionFilterCounts}
                                totalPaperCount={allQuestions.length}
                                subjects={subjectFilterOptions}
                                selectedSubject={subjectFilter}
                                onSubjectChange={setSubjectFilter}
                            />
                        </div>
                        <div className="report-questions-list mt-3 grid min-w-0 grid-cols-1 gap-4">
                            {filteredQuestions.map(({ question: q, index }) => {
                                const resultLabel = !q.attempted ? "Unattempted" : q.correct ? "Correct" : "Incorrect";
                                const resultClass = !q.attempted
                                    ? "opacity-70"
                                    : q.correct
                                        ? "text-green-600"
                                        : "text-red-600";
                                const marksClass = q.marks > 0
                                    ? "text-emerald-400 font-medium"
                                    : q.marks < 0
                                        ? "text-red-400 font-medium"
                                        : "opacity-70";
                                const timeClass = q.timeSpentSeconds > 240
                                    ? "text-red-500 font-medium"
                                    : q.timeSpentSeconds > 180
                                        ? "text-amber-400 font-medium"
                                        : "opacity-70";
                                const selectedOptionKeys = answerToOptionKeys(q.selectedAnswer);
                                const correctOptionKeys = answerToOptionKeys(q.correctAnswer);

                                return (
                                    <div key={q.questionId} className="report-question-card box-border w-full min-w-0 max-w-full overflow-hidden rounded-xl border p-3 shadow-sm sm:p-4" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                                        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
                                            <div className="text-xs opacity-70 break-words">
                                                Q{index + 1} · {q.subject} · {q.topicName}
                                            </div>
                                            <div className="flex min-w-0 flex-wrap items-center justify-end gap-2 text-xs">
                                                {adminMode ? <ReportQuestionEditorButton questionId={q.questionId} questionNumber={index + 1} /> : null}
                                                <div className={`font-medium ${resultClass}`}>{resultLabel}</div>
                                                <div className={timeClass}>Time: {fmtCompact(q.timeSpentSeconds)}</div>
                                                <div><span className="opacity-70">Marks: </span><span className={marksClass}>{q.marks.toFixed(2)}</span></div>
                                            </div>
                                        </div>

                                        <ReportedIssues reports={q.issueReports} adminMode={adminMode} />

                                        <div className="report-question-math mt-3 min-w-0 max-w-full text-base leading-relaxed">
                                            <QuestionContent text={q.questionText} imageUrls={q.imageUrls ?? []} imageSvg={q.imageSvg} />
                                        </div>

                                        {q.options?.length ? (
                                            <div className="report-options-grid mt-4 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
                                                {q.options.map((o) => {
                                                    const selected = selectedOptionKeys.includes(o.key);
                                                    const correct = correctOptionKeys.includes(o.key);
                                                    const optionImageUrls = o.imageUrl ? splitUrlList(o.imageUrl) : [];

                                                    return (
                                                        <div
                                                            key={o.key}
                                                            className={`report-option-card min-w-0 rounded border p-3${correct ? " report-option-correct" : selected ? " report-option-selected" : ""}`}
                                                            style={{
                                                                borderColor: correct
                                                                    ? "rgba(16,185,129,0.5)"
                                                                    : selected
                                                                        ? "rgba(239,68,68,0.45)"
                                                                        : "var(--border)",
                                                                background: correct
                                                                    ? "rgba(16,185,129,0.12)"
                                                                    : selected
                                                                        ? "rgba(239,68,68,0.1)"
                                                                        : "var(--card)",
                                                            }}
                                                        >
                                                            <div className="flex items-start gap-3">
                                                                <div className="mt-0.5 text-xs font-mono opacity-70">{o.key}.</div>
                                                                <div className="report-question-math min-w-0 max-w-full flex-1 text-sm leading-relaxed">
                                                                    <OptionContent text={o.text} imageSvg={o.imageSvg} />

                                                                    {optionImageUrls.length ? (
                                                                        <MediaImageGroup
                                                                            imageUrls={optionImageUrls}
                                                                            altBase={`Option ${o.key}`}
                                                                            variant="option"
                                                                            maxImageHeight={320}
                                                                            className="mt-2"
                                                                        />
                                                                    ) : null}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        ) : null}

                                        <div className="mt-4 grid min-w-0 gap-1 break-words text-sm">
                                            <div>
                                                <span className="opacity-70">Marked answer:</span> {formatAnswer(q.selectedAnswer)}
                                            </div>
                                            <div>
                                                <span className="opacity-70">Correct answer:</span> {formatAnswer(q.correctAnswer)}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                            {filteredQuestions.length === 0 ? (
                                <div className="rounded-xl border p-4 text-sm opacity-70" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                                    No questions match this filter.
                                </div>
                            ) : null}
                        </div>
                    </div>
                </main>

                {mobilePdfReady ? (
                    <div
                        className="report-print-controls fixed inset-x-3 bottom-4 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl border p-3 shadow-2xl backdrop-blur-md"
                        style={{
                            borderColor: "rgba(59, 130, 246, 0.55)",
                            background: "color-mix(in srgb, var(--card) 95%, transparent)",
                            bottom: "calc(1rem + env(safe-area-inset-bottom))",
                        }}
                        role="status"
                    >
                        <div className="min-w-0 text-xs leading-snug">
                            <div className="font-semibold">PDF ready to download</div>
                            <div className="opacity-75">Tap Open PDF, then choose Save as PDF.</div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                            <button
                                type="button"
                                onClick={triggerPrintNow}
                                className={slimHeaderPillClassName}
                                style={getSlimHeaderPillStyle("accent")}
                            >
                                Open PDF
                            </button>
                            <button
                                type="button"
                                onClick={() => setMobilePdfReady(false)}
                                aria-label="Dismiss PDF notice"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-full border text-xs ui-click"
                                style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                            >
                                ×
                            </button>
                        </div>
                    </div>
                ) : null}
            </div>
        </MathJaxContext>
    );
}
