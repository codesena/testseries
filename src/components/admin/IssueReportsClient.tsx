"use client";

import Link from "next/link";
import { useState } from "react";
import { MathJaxContext } from "better-react-mathjax";
import { OptionContent, QuestionContent } from "@/components/common/MathText";
import { MediaImageGroup } from "@/components/common/QuestionMediaLayout";
import { ReportQuestionEditorButton } from "@/components/admin/ReportQuestionEditorButton";
import type { QuestionOption } from "@/lib/types";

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

type IssueReportItem = {
    id: string;
    createdAt: string;
    issue: string;
    details: string | null;
    attemptId: string | null;
    reporterName: string | null;
    reporterUsername: string | null;
    reporterId: string | null;
    attemptOwnerName: string | null;
    attemptOwnerUsername: string | null;
    attemptOwnerId: string | null;
    testId: string | null;
    testTitle: string | null;
    source: "student" | "admin";
};

export type IssueQuestionGroup = {
    questionId: string;
    subjectName: string | null;
    topicName: string | null;
    questionText: string | null;
    imageUrls: string[] | null;
    imageSvg: string | null;
    options: unknown;
    papers: Array<{ id: string; title: string }>;
    reports: IssueReportItem[];
    latestCreatedAt: string;
};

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

function toOptionFromValue(key: string, raw: unknown): QuestionOption {
    if (typeof raw === "string") {
        return { key, text: raw, imageUrl: null };
    }

    if (raw && typeof raw === "object") {
        const row = raw as Record<string, unknown>;
        const maybeText = row.text;
        const maybeImageUrl = row.imageUrl;
        const maybeImageSvg = row.imageSvg;
        return {
            key,
            text: typeof maybeText === "string" ? maybeText : "",
            imageUrl: typeof maybeImageUrl === "string" ? maybeImageUrl : null,
            imageSvg: typeof maybeImageSvg === "string" ? maybeImageSvg : null,
        };
    }

    return { key, text: "", imageUrl: null };
}

function coerceOptions(value: unknown): QuestionOption[] {
    let parsed = value;

    if (typeof parsed === "string") {
        try {
            parsed = JSON.parse(parsed);
        } catch {
            return [];
        }
    }

    if (Array.isArray(parsed)) {
        const out: QuestionOption[] = [];
        for (const item of parsed) {
            if (!item || typeof item !== "object") continue;
            const maybeKey = (item as Record<string, unknown>).key;
            if (typeof maybeKey !== "string") continue;
            out.push(toOptionFromValue(maybeKey, item));
        }
        return out;
    }

    if (parsed && typeof parsed === "object") {
        return Object.entries(parsed as Record<string, unknown>).map(([key, raw]) =>
            toOptionFromValue(key, raw),
        );
    }

    return [];
}

function fmtDate(iso: string) {
    try {
        return new Intl.DateTimeFormat("en-IN", {
            dateStyle: "medium",
            timeStyle: "short",
            timeZone: "Asia/Kolkata",
        }).format(new Date(iso));
    } catch {
        return iso;
    }
}

export function IssueReportsClient({ groups }: { groups: IssueQuestionGroup[] }) {
    const [visibleGroups, setVisibleGroups] = useState(groups);
    const [clearingQuestionId, setClearingQuestionId] = useState<string | null>(null);
    const [clearErrorByQuestionId, setClearErrorByQuestionId] = useState<Record<string, string | null>>({});

    async function clearQuestionIssues(group: IssueQuestionGroup) {
        if (clearingQuestionId) return;
        const reportCount = group.reports.length;
        if (!reportCount || !window.confirm("Clear all issue reports for this question, including any older reports not currently shown?")) return;

        setClearingQuestionId(group.questionId);
        setClearErrorByQuestionId((previous) => ({ ...previous, [group.questionId]: null }));
        try {
            const response = await fetch(`/api/admin/questions/${group.questionId}/issue`, { method: "DELETE" });
            const result = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(result.error ?? "Could not clear issue reports.");
            setVisibleGroups((previous) => previous.filter((item) => item.questionId !== group.questionId));
        } catch (error) {
            setClearErrorByQuestionId((previous) => ({
                ...previous,
                [group.questionId]: error instanceof Error ? error.message : "Could not clear issue reports.",
            }));
        } finally {
            setClearingQuestionId(null);
        }
    }

    return (
        <MathJaxContext config={mathjaxConfig}>
            <div className="grid gap-3 overflow-x-hidden">
                {visibleGroups.map((g, idx) => {
                    const options = coerceOptions(g.options);
                    const questionText = (g.questionText ?? "").trim();

                    return (
                        <div
                            key={g.questionId}
                            className="rounded-2xl border p-4 overflow-hidden"
                            style={{ borderColor: "var(--border)", background: "var(--card)" }}
                        >
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="text-xs opacity-70">
                                    Q{idx + 1}
                                    {g.subjectName ? ` · ${g.subjectName}` : ""}
                                    {g.topicName ? ` · ${g.topicName}` : ""}
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                    <ReportQuestionEditorButton questionId={g.questionId} questionNumber={idx + 1} />
                                    {g.papers.map((paper) => (
                                        <Link
                                            key={paper.id}
                                            href={`/admin/paper/${paper.id}`}
                                            className="inline-flex items-center justify-center h-8 rounded-full border px-3 text-xs whitespace-nowrap ui-click"
                                            style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                            title={paper.title}
                                        >
                                            Open paper
                                        </Link>
                                    ))}
                                    {g.reports.length ? (
                                        <button
                                            type="button"
                                            className="inline-flex items-center justify-center h-8 rounded-full border px-3 text-xs ui-click disabled:opacity-60"
                                            style={{ borderColor: "var(--danger-border)", background: "var(--danger-bg)", color: "var(--danger-fg)" }}
                                            onClick={() => void clearQuestionIssues(g)}
                                            disabled={clearingQuestionId !== null}
                                        >
                                            {clearingQuestionId === g.questionId ? "Clearing…" : "Clear all reports"}
                                        </button>
                                    ) : null}
                                    <div className="text-xs opacity-60">Latest: {fmtDate(g.latestCreatedAt)}</div>
                                </div>
                            </div>
                            {clearErrorByQuestionId[g.questionId] ? (
                                <div className="mt-2 text-sm text-tone-danger">{clearErrorByQuestionId[g.questionId]}</div>
                            ) : null}

                            <div className="mt-3 min-w-0 text-base leading-relaxed">
                                {questionText || g.imageUrls?.length || g.imageSvg ? (
                                    <QuestionContent text={questionText} imageUrls={g.imageUrls ?? []} imageSvg={g.imageSvg} />
                                ) : (
                                    <div className="text-sm opacity-70">Question not found.</div>
                                )}
                            </div>

                            {options.length ? (
                                <div className="mt-5 grid gap-2 sm:grid-cols-2">
                                    {options.map((o) => {
                                        const optionImageUrls = o.imageUrl ? splitUrlList(o.imageUrl) : [];

                                        return (
                                            <div
                                                key={o.key}
                                                className="rounded border p-3 overflow-hidden"
                                                style={{ borderColor: "var(--border)", background: "var(--card)" }}
                                            >
                                                <div className="flex items-start gap-3">
                                                    <div className="mt-0.5 text-xs opacity-70 shrink-0">({o.key})</div>
                                                    <div className="min-w-0 flex-1">
                                                        {o.text || o.imageSvg ? (
                                                            <div className="text-sm min-w-0 overflow-x-auto">
                                                                <OptionContent text={o.text} imageSvg={o.imageSvg} />
                                                            </div>
                                                        ) : null}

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

                            <div className="mt-4 text-xs opacity-70">QuestionId: {g.questionId}</div>

                            <div className="mt-4 grid gap-2">
                                {g.reports.map((r) => {
                                    const reporterLabel = r.reporterUsername
                                        ? `${r.reporterName ?? "—"} (${r.reporterUsername})`
                                        : (r.reporterName ?? r.reporterId ?? "—");
                                    const ownerLabel = r.attemptOwnerUsername
                                        ? `${r.attemptOwnerName ?? "—"} (${r.attemptOwnerUsername})`
                                        : (r.attemptOwnerName ?? r.attemptOwnerId ?? "—");
                                    const meta = [
                                        fmtDate(r.createdAt),
                                        r.testTitle ?? "—",
                                        `Source: ${r.source === "admin" ? "Admin report" : "Student report"}`,
                                        `Reported by: ${reporterLabel}`,
                                        `Attempt owner: ${ownerLabel}`,
                                    ]
                                        .filter(Boolean)
                                        .join(" · ");

                                    return (
                                        <div
                                            key={r.id}
                                            className="rounded border p-3"
                                            style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                        >
                                            <div className="flex flex-wrap items-start justify-between gap-2">
                                                <div className="min-w-0">
                                                    <div className="text-sm font-medium break-words">{r.issue}</div>
                                                    <div className="mt-1 text-xs opacity-70 break-words">{meta}</div>
                                                </div>
                                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                                    {r.attemptId && r.attemptOwnerId && r.testId ? (
                                                        <Link
                                                            href={`/admin/candidate/${r.attemptOwnerId}/test/${r.testId}/attempt/${r.attemptId}/report`}
                                                            className="inline-flex h-8 items-center justify-center rounded-full border px-3 text-xs font-medium whitespace-nowrap ui-click"
                                                            style={{
                                                                borderColor: "rgba(59, 130, 246, 0.5)",
                                                                background: "linear-gradient(135deg, rgba(37,99,235,0.95), rgba(14,165,233,0.9))",
                                                                color: "#e0f2fe",
                                                            }}
                                                        >
                                                            View attempt report
                                                        </Link>
                                                    ) : (
                                                        <div className="text-xs opacity-70 break-all">AttemptId: {r.attemptId ?? "-"}</div>
                                                    )}
                                                </div>
                                            </div>

                                            {r.details ? (
                                                <div className="mt-2 text-sm whitespace-pre-wrap">{r.details}</div>
                                            ) : (
                                                <div className="mt-2 text-sm opacity-70">No comment provided.</div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    );
                })}

                {visibleGroups.length === 0 ? (
                    <div className="text-sm opacity-70">No issue reports yet.</div>
                ) : null}
            </div>
        </MathJaxContext>
    );
}
