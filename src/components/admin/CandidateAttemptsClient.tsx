"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { getAssessmentAdminDeleteAttemptPath } from "@/lib/assessment";

type AttemptItem = {
    id: string;
    status: string;
    overallScore: number | null;
    startTimestamp: string;
    endTimestamp: string | null;
    responseCount: number;
    answeredCount: number;
    totalTimeSeconds: number;
    activityCount: number;
    issueCount: number;
};

type CandidateOption = { id: string; name: string; username: string };

function fmtDate(d: string | null) {
    if (!d) return "—";
    try {
        return new Intl.DateTimeFormat("en-IN", {
            year: "numeric",
            month: "short",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            timeZone: "Asia/Kolkata",
        }).format(new Date(d));
    } catch {
        return d;
    }
}

function fmtTime(seconds: number): string {
    const clamped = Math.max(0, Math.floor(seconds));
    const hh = Math.floor(clamped / 3600);
    const mm = Math.floor((clamped % 3600) / 60);
    const ss = clamped % 60;
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${pad(hh)}:${pad(mm)}:${pad(ss)}`;
}

export function CandidateAttemptsClient({
    initialAttempts,
    candidateId,
    candidateLabel,
    testTitle,
    reportHrefTemplate,
    liveScoreApiTemplate,
    deleteEndpointTemplate,
    activityLabel,
}: {
    initialAttempts: AttemptItem[];
    candidateId: string;
    candidateLabel: string;
    testTitle: string;
    reportHrefTemplate?: string;
    liveScoreApiTemplate?: string;
    deleteEndpointTemplate?: string;
    activityLabel?: string;
}) {
    const [attempts, setAttempts] = useState(initialAttempts);
    const [selectedAttemptId, setSelectedAttemptId] = useState<string | null>(null);
    const [deleting, setDeleting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [transferAttemptId, setTransferAttemptId] = useState<string | null>(null);
    const [transferQuery, setTransferQuery] = useState("");
    const [candidateResults, setCandidateResults] = useState<CandidateOption[]>([]);
    const [targetCandidate, setTargetCandidate] = useState<CandidateOption | null>(null);
    const [loadingCandidates, setLoadingCandidates] = useState(false);
    const [transferring, setTransferring] = useState(false);
    const [transferError, setTransferError] = useState<string | null>(null);
    const [transferSuccess, setTransferSuccess] = useState<{ candidate: CandidateOption; attemptId: string } | null>(null);

    const selected = useMemo(
        () => attempts.find((a) => a.id === selectedAttemptId) ?? null,
        [attempts, selectedAttemptId],
    );
    const transferSelected = useMemo(
        () => attempts.find((a) => a.id === transferAttemptId) ?? null,
        [attempts, transferAttemptId],
    );
    const activeAttemptIds = useMemo(
        () => attempts.filter((attempt) => attempt.status === "IN_PROGRESS").map((attempt) => attempt.id).join(","),
        [attempts],
    );

    useEffect(() => {
        const query = transferQuery.trim();
        if (!transferAttemptId || targetCandidate || query.length === 1) {
            setCandidateResults([]);
            setLoadingCandidates(false);
            return;
        }

        setCandidateResults([]);
        setLoadingCandidates(true);
        setTransferError(null);
        const controller = new AbortController();
        const timeout = window.setTimeout(async () => {
            setTransferError(null);
            try {
                const params = new URLSearchParams({ excludeUserId: candidateId });
                if (query.length >= 2) params.set("q", query);
                const response = await fetch(`/api/admin/candidates?${params.toString()}`, {
                    cache: "no-store",
                    signal: controller.signal,
                });
                const payload = await response.json() as { candidates?: CandidateOption[]; error?: string };
                if (!response.ok) throw new Error(payload.error ?? `${response.status} ${response.statusText}`);
                setCandidateResults(payload.candidates ?? []);
            } catch (e) {
                if (controller.signal.aborted) return;
                setCandidateResults([]);
                setTransferError(e instanceof Error ? e.message : "Could not search candidates");
            } finally {
                if (!controller.signal.aborted) setLoadingCandidates(false);
            }
        }, 250);

        return () => {
            window.clearTimeout(timeout);
            controller.abort();
        };
    }, [candidateId, targetCandidate, transferAttemptId, transferQuery]);

    useEffect(() => {
        if (!liveScoreApiTemplate || !activeAttemptIds) return;

        let cancelled = false;
        let refreshInProgress = false;

        const refreshLiveScores = async () => {
            if (refreshInProgress || cancelled) return;
            refreshInProgress = true;

            try {
                await Promise.all(activeAttemptIds.split(",").map(async (attemptId) => {
                    try {
                        const endpoint = liveScoreApiTemplate.replace(
                            "{attemptId}",
                            encodeURIComponent(attemptId),
                        );
                        const response = await fetch(endpoint, { cache: "no-store" });
                        if (!response.ok) return;

                        const payload = await response.json() as {
                            attempt?: { score?: unknown; totalScore?: unknown; status?: unknown };
                            summary?: { computedTotalScore?: unknown };
                        };
                        const score = payload.attempt?.score
                            ?? payload.attempt?.totalScore
                            ?? payload.summary?.computedTotalScore;
                        const status = payload.attempt?.status;

                        if (cancelled || (typeof score !== "number" && typeof status !== "string")) return;

                        setAttempts((prev) => prev.map((attempt) => attempt.id !== attemptId
                            ? attempt
                            : {
                                ...attempt,
                                ...(typeof score === "number" && Number.isFinite(score)
                                    ? { overallScore: score }
                                    : {}),
                                ...(typeof status === "string" ? { status } : {}),
                            }));
                    } catch {
                        // Keep the latest displayed score while the report endpoint is unavailable.
                    }
                }));
            } finally {
                refreshInProgress = false;
            }
        };

        void refreshLiveScores();
        const timer = window.setInterval(() => void refreshLiveScores(), 5000);

        return () => {
            cancelled = true;
            window.clearInterval(timer);
        };
    }, [activeAttemptIds, liveScoreApiTemplate]);

    async function deleteSelected() {
        if (!selected || deleting) return;

        setDeleting(true);
        setError(null);
        try {
            const deletePath = deleteEndpointTemplate
                ? deleteEndpointTemplate.replace("{attemptId}", selected.id)
                : getAssessmentAdminDeleteAttemptPath(selected.id);

            const res = await fetch(deletePath, {
                method: "DELETE",
                headers: { "content-type": "application/json" },
            });

            if (!res.ok) {
                const text = await res.text().catch(() => "");
                throw new Error(`${res.status} ${res.statusText} ${text}`);
            }

            setAttempts((prev) => prev.filter((a) => a.id !== selected.id));
            setSelectedAttemptId(null);
        } catch (e) {
            const msg = e instanceof Error ? e.message : "Failed to delete attempt";
            setError(msg);
        } finally {
            setDeleting(false);
        }
    }

    async function transferSelectedAttempt() {
        if (!transferSelected || !targetCandidate || transferring) return;
        setTransferring(true);
        setTransferError(null);
        try {
            const path = getAssessmentAdminDeleteAttemptPath(transferSelected.id);
            const response = await fetch(path, {
                method: "PATCH",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ userId: targetCandidate.id }),
            });
            const payload = await response.json() as { error?: string };
            if (!response.ok) throw new Error(payload.error ?? `${response.status} ${response.statusText}`);

            setAttempts((prev) => prev.filter((attempt) => attempt.id !== transferSelected.id));
            setTransferSuccess({ candidate: targetCandidate, attemptId: transferSelected.id });
            setTransferAttemptId(null);
            setTargetCandidate(null);
            setTransferQuery("");
        } catch (e) {
            setTransferError(e instanceof Error ? e.message : "Failed to transfer attempt");
        } finally {
            setTransferring(false);
        }
    }

    return (
        <>
            <div className="mt-6 grid gap-3">
                {transferSuccess ? (
                    <div className="rounded-xl border p-3 text-sm" role="status" style={{ borderColor: "rgba(16,185,129,0.45)", background: "rgba(16,185,129,0.1)" }}>
                        Attempt {transferSuccess.attemptId.slice(0, 8)} moved to {transferSuccess.candidate.name} ({transferSuccess.candidate.username}).{" "}
                        <Link className="underline" href={`/admin/candidate/${transferSuccess.candidate.id}`}>Open candidate</Link>
                    </div>
                ) : null}
                {attempts.map((a) => (
                    <div
                        key={a.id}
                        className="rounded-2xl border p-4 shadow-sm"
                        style={{ borderColor: "var(--border)", background: "var(--card)" }}
                    >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                            <div className="min-w-0">
                                <div className="text-base font-semibold">Attempt {a.id.slice(0, 8)}</div>
                                <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
                                    <span className="inline-flex items-center justify-center h-7 rounded-full border px-2.5 whitespace-nowrap" style={{ borderColor: "var(--border)", background: "var(--muted)" }}>
                                        {a.status}
                                    </span>
                                    <span className="opacity-60">
                                        {a.status === "IN_PROGRESS" ? "Live score" : "Score"} {a.overallScore ?? "—"}
                                    </span>
                                </div>
                                <div className="mt-1 text-xs opacity-60">
                                    Start {fmtDate(a.startTimestamp)} · End {fmtDate(a.endTimestamp)}
                                </div>
                                <div className="mt-1 text-xs opacity-60">
                                    Answered {a.answeredCount}/{a.responseCount} · Time {fmtTime(a.totalTimeSeconds)} ·
                                    {activityLabel ?? "Activities"} {a.activityCount} · Issues {a.issueCount}
                                </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <Link
                                    href={reportHrefTemplate
                                        ? reportHrefTemplate.replace("{attemptId}", a.id)
                                        : `/attempt/${a.id}/report`}
                                    className="inline-flex items-center justify-center h-9 rounded-full border px-3 text-xs whitespace-nowrap ui-click"
                                    style={{
                                        borderColor: "rgba(59, 130, 246, 0.5)",
                                        background: "linear-gradient(135deg, rgba(37,99,235,0.95), rgba(14,165,233,0.9))",
                                        color: "#e0f2fe",
                                    }}
                                >
                                    View report
                                </Link>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setTransferAttemptId(a.id);
                                        setTransferQuery("");
                                        setTargetCandidate(null);
                                        setCandidateResults([]);
                                        setTransferError(null);
                                    }}
                                    className="inline-flex items-center justify-center h-9 rounded-full border px-3 text-xs whitespace-nowrap ui-click"
                                    style={{ borderColor: "var(--accent-border)", background: "var(--accent-bg)", color: "var(--accent-fg)" }}
                                >
                                    Move to candidate
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSelectedAttemptId(a.id);
                                        setError(null);
                                    }}
                                    className="inline-flex items-center justify-center h-9 rounded-full border px-3 text-xs whitespace-nowrap ui-click"
                                    style={{ borderColor: "var(--danger-border)", background: "var(--danger-bg)", color: "var(--danger-fg)" }}
                                >
                                    Delete attempt
                                </button>
                            </div>
                        </div>
                    </div>
                ))}

                {attempts.length === 0 ? (
                    <div className="rounded-xl border p-4 text-sm opacity-70" style={{ borderColor: "var(--border)", background: "var(--muted)" }}>
                        No attempts found for this paper.
                    </div>
                ) : null}
            </div>

            {selected ? (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4"
                    style={{ background: "rgba(0,0,0,0.45)" }}
                    role="dialog"
                    aria-modal="true"
                    aria-label="Delete attempt confirmation"
                >
                    <div
                        className="w-full max-w-lg rounded-lg border p-4"
                        style={{ borderColor: "var(--border)", background: "var(--card)" }}
                    >
                        <div className="text-base font-semibold">Delete attempt?</div>
                        <div className="mt-1 text-sm opacity-70">
                            Review details carefully. This action cannot be undone.
                        </div>

                        <div
                            className="mt-3 rounded border p-3 text-xs"
                            style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                        >
                            <div><span className="opacity-70">Candidate:</span> {candidateLabel}</div>
                            <div><span className="opacity-70">Paper:</span> {testTitle}</div>
                            <div><span className="opacity-70">Attempt ID:</span> {selected.id}</div>
                            <div><span className="opacity-70">Status:</span> {selected.status}</div>
                            <div><span className="opacity-70">Score:</span> {selected.overallScore ?? "—"}</div>
                            <div><span className="opacity-70">Start:</span> {fmtDate(selected.startTimestamp)}</div>
                            <div><span className="opacity-70">End:</span> {fmtDate(selected.endTimestamp)}</div>
                            <div><span className="opacity-70">Answered:</span> {selected.answeredCount}/{selected.responseCount}</div>
                            <div><span className="opacity-70">Total time:</span> {fmtTime(selected.totalTimeSeconds)}</div>
                            <div><span className="opacity-70">{activityLabel ?? "Activity logs"}:</span> {selected.activityCount}</div>
                            <div><span className="opacity-70">Issue reports:</span> {selected.issueCount}</div>
                        </div>

                        {error ? <div className="mt-3 text-xs text-tone-danger">{error}</div> : null}

                        <div className="mt-4 flex items-center justify-end gap-2">
                            <button
                                type="button"
                                className="inline-flex items-center justify-center h-9 rounded-full border px-3 text-xs whitespace-nowrap ui-click"
                                style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                onClick={() => {
                                    if (deleting) return;
                                    setSelectedAttemptId(null);
                                }}
                                disabled={deleting}
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                className="inline-flex items-center justify-center h-9 rounded-full border px-3 text-xs whitespace-nowrap ui-click"
                                style={{ borderColor: "var(--danger-border)", background: "var(--danger-bg-strong)", color: "var(--danger-fg)" }}
                                onClick={() => void deleteSelected()}
                                disabled={deleting}
                            >
                                {deleting ? "Deleting..." : "Yes, delete permanently"}
                            </button>
                        </div>
                    </div>
                </div>
            ) : null}

            {transferSelected ? (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4"
                    style={{ background: "rgba(0,0,0,0.45)" }}
                    role="dialog"
                    aria-modal="true"
                    aria-label="Move attempt to another candidate"
                >
                    <div className="w-full max-w-lg rounded-lg border p-4" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                        <div className="text-base font-semibold">Move attempt to another candidate</div>
                        <p className="mt-1 text-sm opacity-70">
                            The attempt and its saved responses, timing, activity, reflections, and issue reports will move together.
                        </p>
                        <div className="mt-3 rounded border p-3 text-xs" style={{ borderColor: "var(--border)", background: "var(--muted)" }}>
                            <div><span className="opacity-70">Current candidate:</span> {candidateLabel}</div>
                            <div><span className="opacity-70">Paper:</span> {testTitle}</div>
                            <div><span className="opacity-70">Attempt ID:</span> {transferSelected.id}</div>
                        </div>

                        <label className="mt-4 block text-sm">
                            <span className="mb-1 block opacity-70">Choose a candidate or search by name/username</span>
                            <input
                                type="search"
                                value={targetCandidate ? `${targetCandidate.name} (${targetCandidate.username})` : transferQuery}
                                onChange={(event) => {
                                    setTargetCandidate(null);
                                    setTransferQuery(event.target.value);
                                }}
                                placeholder="Type 2+ characters to filter the list"
                                className="h-10 w-full rounded-lg border px-3"
                                style={{ borderColor: "var(--border)", background: "var(--background)", color: "var(--foreground)" }}
                            />
                        </label>

                        {loadingCandidates ? <div className="mt-2 text-xs opacity-60">Searching candidates…</div> : null}
                        {candidateResults.length ? (
                            <div className="mt-2 max-h-48 overflow-y-auto rounded-lg border" style={{ borderColor: "var(--border)" }}>
                                {candidateResults.map((candidate) => (
                                    <button
                                        key={candidate.id}
                                        type="button"
                                        onClick={() => {
                                            setTargetCandidate(candidate);
                                            setCandidateResults([]);
                                            setTransferError(null);
                                        }}
                                        className="block w-full border-b px-3 py-2 text-left text-sm last:border-b-0 ui-row-hover"
                                        style={{ borderColor: "var(--border)" }}
                                    >
                                        <span className="font-medium">{candidate.name}</span>
                                        <span className="ml-2 text-xs opacity-60">{candidate.username}</span>
                                    </button>
                                ))}
                            </div>
                        ) : null}
                        {transferAttemptId && (transferQuery.trim().length === 0 || transferQuery.trim().length >= 2) && !loadingCandidates && !candidateResults.length && !targetCandidate && !transferError ? (
                            <div className="mt-2 text-xs opacity-60">No matching candidates found.</div>
                        ) : null}
                        {targetCandidate ? (
                            <div className="mt-3 rounded-lg border p-2 text-sm" style={{ borderColor: "rgba(59,130,246,0.45)", background: "rgba(59,130,246,0.1)" }}>
                                Selected: {targetCandidate.name} ({targetCandidate.username})
                            </div>
                        ) : null}
                        {transferError ? <div className="mt-3 text-xs text-tone-danger">{transferError}</div> : null}

                        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => {
                                    if (transferring) return;
                                    setTransferAttemptId(null);
                                    setTargetCandidate(null);
                                }}
                                disabled={transferring}
                                className="inline-flex h-9 items-center justify-center rounded-full border px-3 text-xs ui-click"
                                style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                            >Cancel</button>
                            <button
                                type="button"
                                onClick={() => void transferSelectedAttempt()}
                                disabled={!targetCandidate || transferring}
                                className="inline-flex h-9 items-center justify-center rounded-full border px-3 text-xs ui-click disabled:opacity-50"
                                style={{ borderColor: "var(--accent-border)", background: "var(--accent-bg-strong)", color: "var(--accent-fg)" }}
                            >{transferring ? "Moving…" : "Move attempt"}</button>
                        </div>
                    </div>
                </div>
            ) : null}
        </>
    );
}
