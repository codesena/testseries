"use client";

import Link from "next/link";
import { MathJax, MathJaxContext } from "better-react-mathjax";
import { useEffect, useState } from "react";
import { apiGet } from "@/lib/api";
import type { QuestionOption } from "@/lib/types";
import { apiPost } from "@/lib/api";
import { MediaImageGroup } from "@/components/common/QuestionMediaLayout";
import { OptionContent, QuestionContent } from "@/components/common/MathText";
import {
    SlimPageHeader,
    getSlimHeaderPillStyle,
    slimHeaderPillClassName,
} from "@/components/common/SlimPageHeader";
import { formatDateTimeIST } from "@/lib/time";
import { QuestionReportFilterBar, type QuestionFilterValue } from "@/components/report/QuestionReportFilterBar";

const mathjaxConfig = {
    options: {
        enableExplorer: false,
        enableExplorerHelp: false,
        a11y: { explorer: false },
    },
    chtml: {
        displayOverflow: "scroll",
        linebreaks: { inline: false, width: "100%" },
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
        topicAccuracy: Array<{ topic: string; accuracy: number; correct: number; total: number }>;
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
            reflection: {
                wrongReason: string | null;
                leftReason: string | null;
                slowReason: string | null;
                savedAt: string;
            } | null;
        }>;
    };
};

type ReflectionDraft = {
    wrongReason: string;
    leftReason: string;
    slowReason: string;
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

export function AttemptReportClient({ attemptId, adminMode = false }: { attemptId: string; adminMode?: boolean }) {
    const [data, setData] = useState<ReportPayload | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [redirecting, setRedirecting] = useState(false);
    const [attemptNo, setAttemptNo] = useState(0);
    const [exporting, setExporting] = useState(false);
    const [exportMsg, setExportMsg] = useState<string | null>(null);
    const [reflectionByQid, setReflectionByQid] = useState<Record<string, ReflectionDraft>>({});
    const [savingByQid, setSavingByQid] = useState<Record<string, boolean>>({});
    const [saveMsgByQid, setSaveMsgByQid] = useState<Record<string, string | null>>({});
    const [questionFilter, setQuestionFilter] = useState<QuestionFilterValue>("all");
    const reportApiPath = `/api/attempts/${attemptId}/report${adminMode ? "?adminMode=true" : ""}`;

    const filteredQuestions = data?.analytics.perQuestion
        .map((question, index) => ({ question, index }))
        .filter(({ question }) => {
            const incorrect = question.attempted && !question.correct;
            const unattempted = !question.attempted;
            const over4Minutes = question.timeSpentSeconds > 240;
            if (questionFilter === "incorrect") return incorrect;
            if (questionFilter === "unattempted") return unattempted;
            if (questionFilter === "over4") return over4Minutes;
            if (questionFilter === "incorrect-over4") return incorrect && over4Minutes;
            return true;
        }) ?? [];
    const questionFilterCounts: Record<QuestionFilterValue, number> = {
        all: data?.analytics.perQuestion.length ?? 0,
        incorrect: data?.analytics.perQuestion.filter((question) => question.attempted && !question.correct).length ?? 0,
        unattempted: data?.analytics.perQuestion.filter((question) => !question.attempted).length ?? 0,
        over4: data?.analytics.perQuestion.filter((question) => question.timeSpentSeconds > 240).length ?? 0,
        "incorrect-over4": data?.analytics.perQuestion.filter(
            (question) => question.attempted && !question.correct && question.timeSpentSeconds > 240,
        ).length ?? 0,
    };

    useEffect(() => {
        let cancelled = false;
        let intervalId: ReturnType<typeof setInterval> | null = null;

        const applyReportData = (res: ReportPayload) => {
            setData(res);
            setError(null);
            setReflectionByQid((prev) => {
                const next: Record<string, ReflectionDraft> = { ...prev };
                for (const q of res.analytics.perQuestion) {
                    const existing = next[q.questionId];
                    next[q.questionId] = {
                        wrongReason: existing?.wrongReason ?? q.reflection?.wrongReason ?? "",
                        leftReason: existing?.leftReason ?? q.reflection?.leftReason ?? "",
                        slowReason: existing?.slowReason ?? q.reflection?.slowReason ?? "",
                    };
                }
                return next;
            });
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
        return (
            <div className="min-h-screen flex items-center justify-center">
                <div className="text-sm text-red-600">{error}</div>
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

    function exportReportPdf() {
        if (exporting) return;
        if (!data) return;

        setExporting(true);
        setExportMsg(null);
        try {
            window.print();
            setExportMsg("Print dialog opened. Choose Save as PDF.");
        } catch {
            setExportMsg("Failed to export PDF.");
        } finally {
            setExporting(false);
        }
    }

    async function saveReflection(questionId: string) {
        if (adminMode) return;

        const draft = reflectionByQid[questionId] ?? {
            wrongReason: "",
            leftReason: "",
            slowReason: "",
        };

        const wrongReason = draft.wrongReason.trim();
        const leftReason = draft.leftReason.trim();
        const slowReason = draft.slowReason.trim();

        if (!wrongReason && !leftReason && !slowReason) {
            setSaveMsgByQid((prev) => ({
                ...prev,
                [questionId]: "Please write at least one reason before saving.",
            }));
            return;
        }

        setSavingByQid((prev) => ({ ...prev, [questionId]: true }));
        setSaveMsgByQid((prev) => ({ ...prev, [questionId]: null }));
        try {
            await apiPost(`/api/attempts/${attemptId}/report-reflections`, {
                questionId,
                wrongReason,
                leftReason,
                slowReason,
            });
            setSaveMsgByQid((prev) => ({ ...prev, [questionId]: "Saved" }));
        } catch (e) {
            const msg = e instanceof Error ? e.message : "Failed to save";
            setSaveMsgByQid((prev) => ({ ...prev, [questionId]: msg }));
        } finally {
            setSavingByQid((prev) => ({ ...prev, [questionId]: false }));
        }
    }

    return (
        <MathJaxContext config={mathjaxConfig}>
            <div className="min-h-screen min-w-0 w-full flex flex-col">
                <SlimPageHeader
                    badgeLabel="R"
                    title="Attempt Report"
                    subtitle="Review performance, timing, and reflection notes."
                    actions={
                        <>
                            <Link
                                href={`/test/${data.attempt.test.id}/history`}
                                className={slimHeaderPillClassName}
                                style={getSlimHeaderPillStyle()}
                            >
                                History
                            </Link>
                            <Link
                                href="/"
                                className={slimHeaderPillClassName}
                                style={getSlimHeaderPillStyle()}
                            >
                                Home
                            </Link>
                            <button
                                type="button"
                                className={slimHeaderPillClassName}
                                style={getSlimHeaderPillStyle("accent")}
                                onClick={exportReportPdf}
                                disabled={exporting}
                            >
                                {exporting ? "Preparing PDF..." : "Export PDF"}
                            </button>
                        </>
                    }
                />

                <main className="mx-auto box-border w-full min-w-0 max-w-5xl px-4 pt-8 pb-16">
                    <section className="w-full min-w-0 rounded-2xl border p-5 sm:p-6" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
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
                        {exportMsg ? <div className="mt-1 text-xs opacity-70">{exportMsg}</div> : null}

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

                    <div className="mt-6 grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-5">
                        <div className="rounded-xl border p-4" style={{ borderColor: "rgba(59, 130, 246, 0.5)", background: "rgba(37,99,235,0.16)" }}>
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
                        <h2 className="text-lg font-semibold">Section Summary</h2>
                        <div className="mt-3 grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                            {subjects.map(([name, s]) => (
                                <div key={name} className="rounded-lg border p-4" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                                    <div className="font-medium">{name}</div>
                                    <div className="mt-2 text-sm opacity-80">Time: {fmt(s.totalTimeSeconds)}</div>
                                    <div className="text-sm text-emerald-400">Correct: {s.correct}</div>
                                    <div className="text-sm text-red-400">Incorrect: {s.incorrect}</div>
                                    <div className="text-sm opacity-80">Unattempted: {s.unattempted}</div>
                                    <div className="text-sm font-semibold text-emerald-400">Net Score: {s.netScore.toFixed(2)}</div>
                                    <div className="text-sm text-red-400">Net Negative: -{s.netNegative.toFixed(2)}</div>
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="mt-8">
                        <h2 className="text-lg font-semibold">Weak Topics</h2>
                        <div className="mt-3 grid gap-2">
                            {data.analytics.topicAccuracy.slice(0, 8).map((t) => (
                                <div key={t.topic} className="rounded border p-3" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                                    <div className="flex items-center justify-between gap-4">
                                        <div className="font-medium min-w-0 break-words">{t.topic}</div>
                                        <div className="text-sm opacity-70 shrink-0">
                                            {(t.accuracy * 100).toFixed(0)}% ({t.correct}/{t.total})
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="mt-8 min-w-0">
                        <div className="flex min-w-0 flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                            <h2 className="text-lg font-semibold">Question-wise Report</h2>
                            <QuestionReportFilterBar
                                value={questionFilter}
                                onChange={setQuestionFilter}
                                filteredCount={filteredQuestions.length}
                                counts={questionFilterCounts}
                            />
                        </div>
                        <div className="mt-3 grid min-w-0 grid-cols-1 gap-4">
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
                                const tookLong = q.timeSpentSeconds > 240;
                                const draft = reflectionByQid[q.questionId] ?? {
                                    wrongReason: "",
                                    leftReason: "",
                                    slowReason: "",
                                };
                                const selectedOptionKeys = answerToOptionKeys(q.selectedAnswer);
                                const correctOptionKeys = answerToOptionKeys(q.correctAnswer);

                                return (
                                    <div key={q.questionId} className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border p-4 shadow-sm" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                                        <div className="flex flex-wrap items-center justify-between gap-3">
                                            <div className="text-xs opacity-70 break-words">
                                                Q{index + 1} · {q.subject} · {q.topicName}
                                            </div>
                                            <div className="flex flex-wrap items-center justify-end gap-2 text-xs">
                                                <div className={`font-medium ${resultClass}`}>{resultLabel}</div>
                                                <div className={timeClass}>Time: {fmtCompact(q.timeSpentSeconds)}</div>
                                                <div><span className="opacity-70">Marks: </span><span className={marksClass}>{q.marks.toFixed(2)}</span></div>
                                            </div>
                                        </div>

                                        <>
                                            <div className="report-question-math mt-3 min-w-0 max-w-full text-base leading-relaxed">
                                                <QuestionContent text={q.questionText} imageUrls={q.imageUrls ?? []} imageSvg={q.imageSvg} />
                                            </div>

                                            {q.options?.length ? (
                                                <div className="mt-4 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
                                                    {q.options.map((o) => {
                                                        const selected = selectedOptionKeys.includes(o.key);
                                                        const correct = correctOptionKeys.includes(o.key);
                                                        const optionImageUrls = o.imageUrl ? splitUrlList(o.imageUrl) : [];

                                                        return (
                                                            <div
                                                                key={o.key}
                                                                className="min-w-0 rounded border p-3"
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

                                            <div className="mt-4 grid gap-1 text-sm">
                                                <div>
                                                    <span className="opacity-70">Marked answer:</span> {formatAnswer(q.selectedAnswer)}
                                                </div>
                                                <div>
                                                    <span className="opacity-70">Correct answer:</span> {formatAnswer(q.correctAnswer)}
                                                </div>
                                            </div>

                                            {!adminMode && (!q.correct || !q.attempted || tookLong) ? (
                                                <div
                                                    className="mt-4 rounded border p-3"
                                                    style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                                >
                                                    <div className="text-sm font-medium">Reflection</div>
                                                    <div className="mt-1 text-xs opacity-70">
                                                        Add your analysis to improve future attempts.
                                                    </div>

                                                    {!q.correct && q.attempted ? (
                                                        <label className="mt-3 block text-sm">
                                                            <div className="text-xs opacity-70">Why was this answer wrong?</div>
                                                            <textarea
                                                                className="mt-2 w-full min-h-20 rounded border px-3 py-2 bg-transparent ui-field"
                                                                style={{ borderColor: "var(--border)" }}
                                                                value={draft.wrongReason}
                                                                onChange={(e) => {
                                                                    const value = e.target.value;
                                                                    setReflectionByQid((prev) => ({
                                                                        ...prev,
                                                                        [q.questionId]: { ...draft, wrongReason: value },
                                                                    }));
                                                                }}
                                                                placeholder="Example: I misread the condition in line 2 and chose option B too quickly."
                                                            />
                                                        </label>
                                                    ) : null}

                                                    {!q.attempted ? (
                                                        <label className="mt-3 block text-sm">
                                                            <div className="text-xs opacity-70">Why did you leave this question?</div>
                                                            <textarea
                                                                className="mt-2 w-full min-h-20 rounded border px-3 py-2 bg-transparent ui-field"
                                                                style={{ borderColor: "var(--border)" }}
                                                                value={draft.leftReason}
                                                                onChange={(e) => {
                                                                    const value = e.target.value;
                                                                    setReflectionByQid((prev) => ({
                                                                        ...prev,
                                                                        [q.questionId]: { ...draft, leftReason: value },
                                                                    }));
                                                                }}
                                                                placeholder="Example: I wasn't confident with the concept and prioritized other questions."
                                                            />
                                                        </label>
                                                    ) : null}

                                                    {tookLong ? (
                                                        <label className="mt-3 block text-sm">
                                                            <div className="text-xs opacity-70">Why did this take more than 4 minutes?</div>
                                                            <textarea
                                                                className="mt-2 w-full min-h-20 rounded border px-3 py-2 bg-transparent ui-field"
                                                                style={{ borderColor: "var(--border)" }}
                                                                value={draft.slowReason}
                                                                onChange={(e) => {
                                                                    const value = e.target.value;
                                                                    setReflectionByQid((prev) => ({
                                                                        ...prev,
                                                                        [q.questionId]: { ...draft, slowReason: value },
                                                                    }));
                                                                }}
                                                                placeholder="Example: I tried two long methods before finding the shorter approach."
                                                            />
                                                        </label>
                                                    ) : null}

                                                    <div className="mt-3 flex flex-wrap items-center gap-3">
                                                        <button
                                                            type="button"
                                                            className="inline-flex items-center justify-center h-9 rounded-full border px-3 text-xs whitespace-nowrap ui-click"
                                                            style={{ borderColor: "var(--border)", background: "var(--card)" }}
                                                            onClick={() => void saveReflection(q.questionId)}
                                                            disabled={Boolean(savingByQid[q.questionId])}
                                                        >
                                                            {savingByQid[q.questionId] ? "Saving..." : "Save reflection"}
                                                        </button>
                                                        {saveMsgByQid[q.questionId] ? (
                                                            <div className="text-xs opacity-70">{saveMsgByQid[q.questionId]}</div>
                                                        ) : null}
                                                    </div>
                                                </div>
                                            ) : null}
                                        </>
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
            </div>
        </MathJaxContext>
    );
}
