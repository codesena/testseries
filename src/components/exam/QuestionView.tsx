"use client";

import { memo, useState } from "react";
import type { AttemptQuestion } from "@/lib/types";
import { apiPost } from "@/lib/api";
import type { PaletteStatus } from "@/components/exam/palette";
import { MediaImageGroup } from "@/components/common/QuestionMediaLayout";
import { OptionContent, QuestionContent } from "@/components/common/MathText";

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

function statusLabel(s: PaletteStatus) {
    switch (s) {
        case "NOT_VISITED":
            return "Not visited";
        case "VISITED_NOT_ANSWERED":
            return "Visited";
        case "ANSWERED_SAVED":
            return "Answered";
        case "MARKED_FOR_REVIEW":
            return "Marked";
        case "ANSWERED_MARKED_FOR_REVIEW":
            return "Answered + Marked";
    }
}

function statusBadgeClass(s: PaletteStatus) {
    switch (s) {
        case "NOT_VISITED":
            return "bg-[var(--muted)] text-[var(--foreground)]";
        case "VISITED_NOT_ANSWERED":
            return "bg-amber-300 text-amber-950";
        case "ANSWERED_SAVED":
            return "bg-emerald-400 text-emerald-950";
        case "MARKED_FOR_REVIEW":
            return "bg-violet-400 text-violet-950";
        case "ANSWERED_MARKED_FOR_REVIEW":
            return "bg-violet-700 text-white";
    }
}

export const QuestionView = memo(function QuestionView({
    attemptId,
    questionNumber,
    question,
    answer,
    paletteStatus,
    timerLabel,
    timerUrgent = false,
    onSetAnswer,
}: {
    attemptId: string;
    questionNumber?: number;
    question: AttemptQuestion;
    answer: unknown;
    paletteStatus: PaletteStatus;
    timerLabel: string;
    timerUrgent?: boolean;
    onSetAnswer: (value: unknown) => void;
}) {
    const scheme = question.markingSchemeType;
    const selectedSingle = typeof answer === "string" ? answer : null;
    const selectedMulti = Array.isArray(answer) ? new Set(answer.map(String)) : new Set<string>();
    const numericValue =
        typeof answer === "number" ? String(answer) : typeof answer === "string" ? answer : "";

    const [issueOpen, setIssueOpen] = useState(false);
    const [issue, setIssue] = useState<string>("");
    const [details, setDetails] = useState<string>("");
    const [sendingIssue, setSendingIssue] = useState(false);
    const [issueError, setIssueError] = useState<string | null>(null);

    async function submitIssue() {
        if (sendingIssue) return;
        const trimmedIssue = issue.trim();
        const trimmedDetails = details.trim();
        if (!trimmedIssue) return;

        setSendingIssue(true);
        setIssueError(null);
        try {
            await apiPost(
                `/api/attempts/${attemptId}/questions/${question.id}/issue`,
                {
                    issue: trimmedIssue,
                    details: trimmedDetails ? trimmedDetails : undefined,
                },
            );
            setIssueOpen(false);
            setIssue("");
            setDetails("");
        } catch (e) {
            const msg = e instanceof Error ? e.message : "Failed to submit issue";
            setIssueError(msg);
        } finally {
            setSendingIssue(false);
        }
    }

    return (
        <div className="exam-question-view space-y-2 sm:space-y-3">
            <div className="exam-question-header-row grid min-h-8 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 sm:flex sm:flex-wrap sm:gap-y-1.5">
                <div className="min-w-0 text-sm font-medium">
                    <span className="opacity-70">Q{questionNumber ?? "?"}</span>
                </div>
                <div className="exam-mobile-timer-group inline-flex min-w-0 items-center justify-self-center gap-1.5 sm:hidden">
                    <span className="exam-mobile-subject max-w-28 truncate text-[10px] opacity-75">{question.subject.name}</span>
                    <span
                        className="exam-mobile-timer inline-flex h-8 min-w-0 items-center rounded-full border px-2.5 text-[11px] font-mono whitespace-nowrap"
                        style={{
                            borderColor: timerUrgent ? "var(--danger-border)" : "var(--border)",
                            background: timerUrgent ? "var(--danger-bg-strong)" : "var(--muted)",
                            color: timerUrgent ? "var(--danger-fg)" : undefined,
                        }}
                        aria-label={`Time remaining ${timerLabel}`}
                    >
                        ⏱ {timerLabel}
                    </span>
                </div>
                <div className="flex shrink-0 items-center justify-self-end gap-1 whitespace-nowrap sm:ml-auto sm:gap-2">
                    <span
                        className={`exam-question-status inline-flex min-h-7 items-center rounded-full border px-1.5 text-[9px] font-medium whitespace-nowrap sm:px-2.5 sm:text-[11px] ${statusBadgeClass(paletteStatus)}`}
                        style={{ borderColor: "var(--border)" }}
                    >
                        {statusLabel(paletteStatus)}
                    </span>
                    <button
                        className="exam-question-issue inline-flex min-h-8 items-center justify-center rounded-full border px-2 text-[10px] whitespace-nowrap ui-click sm:px-2.5 sm:text-[11px]"
                        style={{ borderColor: "var(--border)", background: "transparent" }}
                        onClick={() => {
                            setIssueOpen(true);
                            setIssueError(null);
                            setIssue((v) => (v ? v : "Wrong answer"));
                        }}
                        type="button"
                    >
                        <span className="exam-mobile-issue-label sm:hidden">Issue</span>
                        <span className="exam-desktop-issue-label hidden sm:inline">Report issue</span>
                    </button>
                </div>
            </div>

            <div className="exam-question-stem min-w-0 max-w-full [overflow-wrap:anywhere] text-base leading-relaxed">
                <QuestionContent text={question.questionText} imageUrls={question.imageUrls ?? []} imageSvg={question.imageSvg} />
            </div>

            <div className="mt-4 grid min-w-0 gap-1.5 sm:grid-cols-2">
                {scheme === "MAINS_NUMERICAL" || scheme === "ADV_NAT" ? (
                    <label
                        className="rounded border p-3 ui-click"
                        style={{ borderColor: "var(--border)", background: "var(--card)" }}
                    >
                        <div className="text-xs opacity-70">Enter numerical answer</div>
                        <input
                            className="mt-2 w-full rounded border px-3 py-2 bg-transparent ui-field"
                            style={{ borderColor: "var(--border)" }}
                            inputMode="decimal"
                            value={numericValue}
                            onChange={(e) => onSetAnswer(e.target.value)}
                            placeholder="e.g. 12 or 3.5"
                        />
                    </label>
                ) : (
                    question.options.map((o) => {
                        const checked =
                            scheme === "ADV_MULTI_CORRECT"
                                ? selectedMulti.has(o.key)
                                : selectedSingle === o.key;

                        const optionImageUrls = o.imageUrl ? splitUrlList(o.imageUrl) : [];

                        return (
                            <label
                                key={o.key}
                                className="group block w-full min-w-0 cursor-pointer rounded-lg border p-2 text-left transition-all focus-within:ring-2 focus-within:ring-blue-500/50 ui-click hover:shadow-sm"
                                onClickCapture={() => {
                                    if (scheme !== "ADV_MULTI_CORRECT") onSetAnswer(o.key);
                                }}
                                style={{
                                    borderColor: checked ? "rgba(59,130,246,0.85)" : "var(--border)",
                                    background: checked ? "rgba(59,130,246,0.12)" : "transparent",
                                    boxShadow: checked ? "inset 3px 0 0 rgba(59,130,246,0.95)" : undefined,
                                }}
                            >
                                <div className="flex min-w-0 items-start gap-2">
                                    <input
                                        type={scheme === "ADV_MULTI_CORRECT" ? "checkbox" : "radio"}
                                        name={scheme === "ADV_MULTI_CORRECT" ? undefined : "opt"}
                                        className="sr-only"
                                        checked={checked}
                                        onChange={() => {
                                            if (scheme === "ADV_MULTI_CORRECT") {
                                                const next = new Set(selectedMulti);
                                                if (next.has(o.key)) next.delete(o.key);
                                                else next.add(o.key);
                                                onSetAnswer(Array.from(next).sort());
                                            } else {
                                                onSetAnswer(o.key);
                                            }
                                        }}
                                    />
                                    <span
                                        className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md border px-1 text-[11px] font-semibold transition-colors"
                                        style={{
                                            borderColor: checked ? "rgba(59,130,246,0.85)" : "var(--border)",
                                            background: checked ? "#3b82f6" : "var(--muted)",
                                            color: checked ? "#ffffff" : "var(--muted-foreground)",
                                        }}
                                    >
                                        {o.key}
                                    </span>
                                    <div className="min-w-0 flex-1 text-sm leading-normal">
                                        {o.text || o.imageSvg ? <OptionContent text={o.text} imageSvg={o.imageSvg} className="exam-option-content" /> : null}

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
                            </label>
                        );
                    })
                )}
            </div>

            {issueOpen ? (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4"
                    style={{ background: "rgba(0,0,0,0.45)" }}
                    role="dialog"
                    aria-modal="true"
                    aria-label="Report question issue"
                >
                    <div
                        className="w-full max-w-md rounded-lg border p-4"
                        style={{ borderColor: "var(--border)", background: "var(--card)" }}
                    >
                        <div className="text-base font-semibold">Report issue</div>
                        <div className="mt-1 text-sm opacity-70">
                            Tell us what’s wrong with this question.
                        </div>

                        <label className="mt-4 block text-sm">
                            <div className="text-xs opacity-70">What is the issue?</div>
                            <select
                                className="mt-2 w-full rounded border px-3 py-2 bg-transparent ui-field"
                                style={{ borderColor: "var(--border)" }}
                                value={issue}
                                onChange={(e) => setIssue(e.target.value)}
                                disabled={sendingIssue}
                            >
                                <option value="">Select…</option>
                                <option value="Wrong answer">Wrong answer</option>
                                <option value="Wrong question statement">Wrong question statement</option>
                                <option value="Typo / formatting">Typo / formatting</option>
                                <option value="Image missing">Image missing</option>
                                <option value="Other">Other</option>
                            </select>
                        </label>

                        <label className="mt-3 block text-sm">
                            <div className="text-xs opacity-70">Details (optional)</div>
                            <textarea
                                className="mt-2 w-full min-h-24 rounded border px-3 py-2 bg-transparent ui-field"
                                style={{ borderColor: "var(--border)" }}
                                value={details}
                                onChange={(e) => setDetails(e.target.value)}
                                placeholder="Add any extra context (e.g. which option is wrong)"
                                disabled={sendingIssue}
                            />
                        </label>

                        {issueError ? (
                            <div className="mt-3 text-sm text-red-600">{issueError}</div>
                        ) : null}

                        <div className="mt-4 flex items-center justify-end gap-2">
                            <button
                                type="button"
                                className="inline-flex items-center justify-center h-9 rounded-full border px-3 text-xs whitespace-nowrap ui-click"
                                style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                onClick={() => setIssueOpen(false)}
                                disabled={sendingIssue}
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                className="inline-flex items-center justify-center h-9 rounded-full border px-3 text-xs font-medium whitespace-nowrap ui-click"
                                style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                onClick={() => void submitIssue()}
                                disabled={sendingIssue || issue.trim().length === 0}
                            >
                                {sendingIssue ? "Submitting…" : "Submit"}
                            </button>
                        </div>
                    </div>
                </div>
            ) : null}
        </div>
    );
});
