"use client";

import { MathJaxContext } from "better-react-mathjax";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { apiGet, apiPost } from "@/lib/api";
import type { AttemptPayload, AttemptQuestion } from "@/lib/types";
import {
    deleteOutboxItem,
    enqueueOutbox,
    listOutbox,
    loadAttemptSnapshot,
    saveAttemptSnapshot,
} from "@/lib/localDb";
import {
    type PaletteStatus,
} from "@/components/exam/palette";
import { QuestionView } from "@/components/exam/QuestionView";
import { QuestionPalette } from "@/components/exam/QuestionPalette";
import { MobilePaletteToggle, MobileQuestionPaletteSheet } from "@/components/exam/MobileQuestionPalette";
import { ThemeToggle } from "@/components/ThemeToggle";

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

type AnswerByQid = Record<string, unknown>;

type PaletteByQid = Record<string, PaletteStatus>;

type TimeByQid = Record<string, number>;

type OutboxKind = "response" | "event" | "submit";

function sleep(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableApiError(msg: string): boolean {
    return (
        /^408\b|^425\b|^429\b|^500\b|^502\b|^503\b|^504\b/.test(msg) ||
        /failed to fetch|networkerror|load failed|network request failed/i.test(msg)
    );
}

async function getAttemptWithRetry(attemptId: string): Promise<AttemptPayload> {
    const maxAttempts = 6;

    for (let i = 0; i < maxAttempts; i += 1) {
        try {
            return await apiGet<AttemptPayload>(`/api/attempts/${attemptId}`);
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Failed to load attempt";
            if (!isRetryableApiError(msg) || i === maxAttempts - 1) throw err;
            await sleep(400 * (i + 1));
        }
    }

    throw new Error("Failed to load attempt");
}

async function waitForReportReady(attemptId: string): Promise<boolean> {
    const maxAttempts = 12;

    for (let i = 0; i < maxAttempts; i += 1) {
        try {
            await apiGet(`/api/attempts/${attemptId}/report`);
            return true;
        } catch (err) {
            const msg = err instanceof Error ? err.message : "";

            if (/^401\b/.test(msg)) throw err;

            const canRetry =
                /^404\b|^409\b/.test(msg) || isRetryableApiError(msg);
            if (!canRetry) return false;

            await sleep(500 + i * 300);
        }
    }

    return false;
}

async function safePost<T>(
    path: string,
    body: unknown,
    fallback: { attemptId: string; kind: OutboxKind; payload: unknown },
): Promise<T | null> {
    try {
        return await apiPost<T>(path, body);
    } catch (err) {
        const msg = err instanceof Error ? err.message : "";
        // Non-retryable / stateful errors: don't enqueue, it will just grow the outbox forever.
        if (/^(401|403|404|409)\b/.test(msg)) {
            return null;
        }
        await enqueueOutbox({
            attemptId: fallback.attemptId,
            kind: fallback.kind,
            payload: fallback.payload,
        });
        return null;
    }
}

function formatTime(s: number) {
    const clamped = Math.max(0, s);
    const hh = Math.floor(clamped / 3600);
    const mm = Math.floor((clamped % 3600) / 60);
    const ss = clamped % 60;
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${pad(hh)}:${pad(mm)}:${pad(ss)}`;
}

export function ExamClient({ attemptId }: { attemptId: string }) {
    const router = useRouter();

    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);

    const [questions, setQuestions] = useState<AttemptQuestion[]>([]);
    const [testTitle, setTestTitle] = useState<string>("");
    const [durationSeconds, setDurationSeconds] = useState<number>(180 * 60);
    const [studentName, setStudentName] = useState<string | null>(null);
    const [reportPath, setReportPath] = useState<string>(`/attempt/${attemptId}/report`);

    const [activeQuestionId, setActiveQuestionId] = useState<string | null>(null);
    const questionContentRef = useRef<HTMLDivElement>(null);
    const [paletteByQid, setPaletteByQid] = useState<PaletteByQid>({});
    const [answersByQid, setAnswersByQid] = useState<AnswerByQid>({});
    const [timeByQid, setTimeByQid] = useState<TimeByQid>({});

    const syncedTimeByQidRef = useRef<Record<string, number>>({});

    const [timeLeftSeconds, setTimeLeftSeconds] = useState<number>(durationSeconds);

    const activeQuestionIdRef = useRef<string | null>(null);
    const paletteByQidRef = useRef<PaletteByQid>({});
    const timeByQidRef = useRef<TimeByQid>({});
    const timeLeftSecondsRef = useRef<number>(durationSeconds);

    const [attemptStartMs, setAttemptStartMs] = useState<number | null>(null);

    const autoSubmittedRef = useRef(false);

    const serverOffsetMsRef = useRef<number>(0);
    const attemptStartMsRef = useRef<number>(0);

    const idleTimeoutMs =
        Number(process.env.NEXT_PUBLIC_IDLE_TIMEOUT_MS ?? 300000) || 300000;
    const heartbeatIntervalMs =
        Number(process.env.NEXT_PUBLIC_HEARTBEAT_INTERVAL_MS ?? 30000) || 30000;

    const [idlePaused, setIdlePaused] = useState(false);
    const idleLoggedRef = useRef(false);
    const lastActivityRef = useRef<number>(Date.now());

    const [submitConfirmOpen, setSubmitConfirmOpen] = useState(false);
    const [paletteOpen, setPaletteOpen] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const submittingRef = useRef(false);
    const [saveNextNotice, setSaveNextNotice] = useState<string | null>(null);
    const saveNextNoticeTimeoutRef = useRef<number | null>(null);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const fullscreenRequestInFlightRef = useRef(false);

    const clearSaveNextNotice = useCallback(() => {
        if (saveNextNoticeTimeoutRef.current !== null) {
            window.clearTimeout(saveNextNoticeTimeoutRef.current);
            saveNextNoticeTimeoutRef.current = null;
        }
        setSaveNextNotice(null);
    }, []);

    const showSaveNextNotice = useCallback((message: string) => {
        if (saveNextNoticeTimeoutRef.current !== null) {
            window.clearTimeout(saveNextNoticeTimeoutRef.current);
        }
        setSaveNextNotice(message);
        saveNextNoticeTimeoutRef.current = window.setTimeout(() => {
            saveNextNoticeTimeoutRef.current = null;
            setSaveNextNotice(null);
        }, 4000);
    }, []);

    useEffect(() => () => {
        if (saveNextNoticeTimeoutRef.current !== null) {
            window.clearTimeout(saveNextNoticeTimeoutRef.current);
        }
    }, []);

    const activeQuestion = useMemo(
        () => questions.find((q) => q.id === activeQuestionId) ?? null,
        [questions, activeQuestionId],
    );
    const isFirstQuestion = questions.length > 0 && questions[0]?.id === activeQuestionId;
    const isLastQuestion = questions.length > 0 && questions[questions.length - 1]?.id === activeQuestionId;

    useEffect(() => {
        activeQuestionIdRef.current = activeQuestionId;
    }, [activeQuestionId]);

    useEffect(() => {
        questionContentRef.current?.scrollTo({ top: 0 });
    }, [activeQuestionId]);

    useEffect(() => {
        paletteByQidRef.current = paletteByQid;
    }, [paletteByQid]);

    useEffect(() => {
        timeByQidRef.current = timeByQid;
    }, [timeByQid]);

    useEffect(() => {
        timeLeftSecondsRef.current = timeLeftSeconds;
    }, [timeLeftSeconds]);

    const subjects = useMemo(() => {
        const map = new Map<number, string>();
        for (const q of questions) map.set(q.subject.id, q.subject.name);
        return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
    }, [questions]);

    const studentFirstName = useMemo(() => {
        const raw = (studentName ?? "").trim();
        if (!raw) return "Student";
        return raw.split(/\s+/)[0];
    }, [studentName]);

    const orderedSubjectIds = useMemo(() => {
        const seen = new Set<number>();
        const ids: number[] = [];
        for (const q of questions) {
            if (seen.has(q.subject.id)) continue;
            seen.add(q.subject.id);
            ids.push(q.subject.id);
        }
        return ids;
    }, [questions]);

    const [activeSubjectId, setActiveSubjectId] = useState<number | null>(null);

    const questionsInActiveSubject = useMemo(() => {
        if (!activeSubjectId) return questions;
        return questions.filter((q) => q.subject.id === activeSubjectId);
    }, [questions, activeSubjectId]);

    const totalQuestions = questions.length;
    const answeredCount = useMemo(
        () => Object.values(paletteByQid).filter((v) => v === "ANSWERED_SAVED" || v === "ANSWERED_MARKED_FOR_REVIEW").length,
        [paletteByQid],
    );
    const markedCount = useMemo(
        () => Object.values(paletteByQid).filter((v) => v === "MARKED_FOR_REVIEW" || v === "ANSWERED_MARKED_FOR_REVIEW").length,
        [paletteByQid],
    );
    const progressPercent = totalQuestions > 0 ? Math.round((answeredCount / totalQuestions) * 100) : 0;

    async function flushOutbox() {
        const items = await listOutbox(attemptId);
        items.sort((a, b) => (a.id ?? 0) - (b.id ?? 0));

        for (const item of items) {
            if (item.id == null) continue;
            try {
                if (item.kind === "response") {
                    await apiPost(`/api/attempts/${attemptId}/responses`, item.payload);
                } else if (item.kind === "event") {
                    await apiPost(`/api/attempts/${attemptId}/events`, item.payload);
                } else if (item.kind === "submit") {
                    await apiPost(`/api/attempts/${attemptId}/submit`, item.payload);
                }
                await deleteOutboxItem(item.id);
            } catch (err) {
                const msg = err instanceof Error ? err.message : "";
                // If the server says attempt is already submitted / not found, drop the stale item.
                if (/^(404|409)\b/.test(msg)) {
                    await deleteOutboxItem(item.id);
                    continue;
                }
                break;
            }
        }
    }

    function flushActiveQuestionTimeKeepalive(reason: string) {
        if (!activeQuestionId) return;

        const local = timeByQid[activeQuestionId] ?? 0;
        const synced = syncedTimeByQidRef.current[activeQuestionId] ?? 0;
        const delta = Math.max(0, local - synced);
        if (delta <= 0) return;

        syncedTimeByQidRef.current[activeQuestionId] = local;
        const payload = {
            questionId: activeQuestionId,
            paletteStatus: paletteByQid[activeQuestionId] ?? "VISITED_NOT_ANSWERED",
            timeDeltaSeconds: delta,
            action: "TIME_SYNC" as const,
        };

        try {
            fetch(`/api/attempts/${attemptId}/responses`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify(payload),
                keepalive: true,
            });
            fetch(`/api/attempts/${attemptId}/events`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ type: "HEARTBEAT", questionId: activeQuestionId, payload: { reason } }),
                keepalive: true,
            });
        } catch {
            // Best-effort only.
        }
    }

    function logEvent(type: string, questionId?: string, payload?: unknown) {
        void safePost(
            `/api/attempts/${attemptId}/events`,
            { type, questionId, payload },
            {
                attemptId,
                kind: "event",
                payload: { type, questionId, payload },
            },
        );
    }

    async function persistSnapshot(next?: Partial<Parameters<typeof saveAttemptSnapshot>[0]>) {
        const snapshot = {
            attemptId,
            activeQuestionId,
            paletteByQuestionId: paletteByQid,
            answersByQuestionId: answersByQid,
            timeByQuestionId: timeByQid,
            updatedAt: new Date().toISOString(),
            ...next,
        };
        await saveAttemptSnapshot(snapshot);
    }

    // Load: snapshot first, then server
    useEffect(() => {
        let cancelled = false;

        (async () => {
            setLoading(true);
            setLoadError(null);

            try {
                const snapshot = await loadAttemptSnapshot(attemptId);
                const snapshotActiveQuestionId = snapshot?.activeQuestionId ?? null;
                if (!cancelled && snapshot) {
                    setActiveQuestionId(snapshot.activeQuestionId);
                    setPaletteByQid(snapshot.paletteByQuestionId as PaletteByQid);
                    setAnswersByQid(snapshot.answersByQuestionId);
                    setTimeByQid(snapshot.timeByQuestionId);
                }

                const data = await getAttemptWithRetry(attemptId);
                if (cancelled) return;

                const nextReportPath = data.attempt.test.isAdvancedFormat
                    ? `/advance/${attemptId}/report`
                    : `/attempt/${attemptId}/report`;
                setReportPath(nextReportPath);

                if (data.attempt.status !== "IN_PROGRESS") {
                    router.push(nextReportPath);
                    return;
                }

                setQuestions(data.attempt.questions);
                setTestTitle(data.attempt.test.title);
                setDurationSeconds(data.attempt.test.totalDurationMinutes * 60);
                setStudentName(data.attempt.studentName);

                const serverNowMs = Date.parse(data.attempt.serverNow);
                serverOffsetMsRef.current = serverNowMs - Date.now();

                const nextAttemptStartMs = Date.parse(data.attempt.startTimestamp);
                attemptStartMsRef.current = nextAttemptStartMs;
                setAttemptStartMs(nextAttemptStartMs);

                // Initialize remaining time immediately (important when duration equals default).
                const nextDurationSeconds = data.attempt.test.totalDurationMinutes * 60;
                const nowServer = Date.now() + serverOffsetMsRef.current;
                const elapsedSeconds = Math.floor((nowServer - nextAttemptStartMs) / 1000);
                setTimeLeftSeconds(nextDurationSeconds - elapsedSeconds);

                const initPalette: PaletteByQid = {};
                const initAnswers: AnswerByQid = {};
                const initTimes: TimeByQid = {};
                for (const q of data.attempt.questions) {
                    initPalette[q.id] = "NOT_VISITED";
                    initAnswers[q.id] = null;
                    initTimes[q.id] = 0;
                }
                for (const r of data.attempt.responses) {
                    initPalette[r.questionId] = r.paletteStatus as PaletteStatus;
                    initAnswers[r.questionId] = r.selectedAnswer;
                    initTimes[r.questionId] = r.timeSpentSeconds;
                }

                syncedTimeByQidRef.current = { ...initTimes };

                setPaletteByQid((prev) => ({ ...initPalette, ...prev }));
                setAnswersByQid((prev) => ({ ...initAnswers, ...prev }));
                setTimeByQid((prev) => ({ ...initTimes, ...prev }));

                const hasQuestion = (qid: string | null) =>
                    Boolean(qid && data.attempt.questions.some((q) => q.id === qid));

                const fallbackQuestionId = data.attempt.questions[0]?.id ?? null;
                const restoredQuestionId = hasQuestion(snapshotActiveQuestionId)
                    ? snapshotActiveQuestionId
                    : fallbackQuestionId;

                setActiveQuestionId((prev) => (hasQuestion(prev) ? prev : restoredQuestionId));

                setActiveSubjectId((prev) => {
                    if (prev && data.attempt.questions.some((q) => q.subject.id === prev)) {
                        return prev;
                    }

                    const subjectFromRestoredQuestion = data.attempt.questions.find(
                        (q) => q.id === restoredQuestionId,
                    )?.subject.id;

                    return subjectFromRestoredQuestion ?? data.attempt.questions[0]?.subject.id ?? null;
                });

                void flushOutbox();
            } catch (e) {
                const msg = e instanceof Error ? e.message : "Failed to load attempt";
                if (msg.startsWith("401")) {
                    router.push("/login");
                    return;
                }
                setLoadError(msg);
            } finally {
                setLoading(false);
            }
        })();

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [attemptId]);

    // Master timer tick
    useEffect(() => {
        if (attemptStartMs == null) return;

        const timer = window.setInterval(() => {
            const nowServer = Date.now() + serverOffsetMsRef.current;
            const elapsedSeconds = Math.floor((nowServer - attemptStartMs) / 1000);
            const left = durationSeconds - elapsedSeconds;
            setTimeLeftSeconds(left);

            if (left <= 0) {
                window.clearInterval(timer);
            }
        }, 1000);

        return () => window.clearInterval(timer);
    }, [attemptStartMs, durationSeconds]);

    useEffect(() => {
        if (timeLeftSeconds > 0) return;
        if (autoSubmittedRef.current) return;
        autoSubmittedRef.current = true;
        void submit();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [timeLeftSeconds]);

    // Per-question timer tick
    useEffect(() => {
        if (!activeQuestionId) return;

        const tick = window.setInterval(() => {
            if (idlePaused) return;
            setTimeByQid((prev) => ({
                ...prev,
                [activeQuestionId]: (prev[activeQuestionId] ?? 0) + 1,
            }));
        }, 1000);

        return () => window.clearInterval(tick);
    }, [activeQuestionId, idlePaused]);

    // Idle detection
    useEffect(() => {
        const onActivity = () => {
            lastActivityRef.current = Date.now();
            if (idlePaused) {
                setIdlePaused(false);
                idleLoggedRef.current = false;
                logEvent("IDLE_END", activeQuestionId ?? undefined);
            }
        };

        window.addEventListener("mousemove", onActivity, { passive: true });
        window.addEventListener("keydown", onActivity);
        window.addEventListener("mousedown", onActivity);

        const poll = window.setInterval(() => {
            const idleFor = Date.now() - lastActivityRef.current;
            if (!idlePaused && idleFor >= idleTimeoutMs) {
                setIdlePaused(true);
                if (!idleLoggedRef.current) {
                    idleLoggedRef.current = true;
                    logEvent("IDLE_START", activeQuestionId ?? undefined, { idleForMs: idleFor });
                }
            }
        }, 1000);

        return () => {
            window.removeEventListener("mousemove", onActivity);
            window.removeEventListener("keydown", onActivity);
            window.removeEventListener("mousedown", onActivity);
            window.clearInterval(poll);
        };
    }, [activeQuestionId, idlePaused, idleTimeoutMs]);

    // Visibility / fullscreen proctoring
    useEffect(() => {
        const onVis = () => {
            if (document.visibilityState === "hidden") logEvent("TAB_HIDDEN", activeQuestionId ?? undefined);
            else logEvent("TAB_VISIBLE", activeQuestionId ?? undefined);
        };
        const onFs = () => {
            const active = Boolean(document.fullscreenElement);
            setIsFullscreen(active);
            if (!active) logEvent("FULLSCREEN_EXIT", activeQuestionId ?? undefined);
            else logEvent("FULLSCREEN_ENTER", activeQuestionId ?? undefined);
        };

        setIsFullscreen(Boolean(document.fullscreenElement));

        document.addEventListener("visibilitychange", onVis);
        document.addEventListener("fullscreenchange", onFs);
        document.addEventListener("webkitfullscreenchange", onFs as EventListener);

        return () => {
            document.removeEventListener("visibilitychange", onVis);
            document.removeEventListener("fullscreenchange", onFs);
            document.removeEventListener("webkitfullscreenchange", onFs as EventListener);
        };
    }, [activeQuestionId]);

    // Best-effort flush on tab close / navigation away
    useEffect(() => {
        const onPageHide = () => {
            flushActiveQuestionTimeKeepalive("pagehide");
            void persistSnapshot();
        };
        window.addEventListener("pagehide", onPageHide);
        return () => window.removeEventListener("pagehide", onPageHide);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeQuestionId, paletteByQid, timeByQid]);

    // Security-ish UX hardening
    useEffect(() => {
        const onContextMenu = (e: Event) => e.preventDefault();
        const onKeyDown = (e: KeyboardEvent) => {
            const key = e.key.toLowerCase();
            const ctrlOrMeta = e.ctrlKey || e.metaKey;

            if (ctrlOrMeta && ["c", "v", "x"].includes(key)) {
                e.preventDefault();
                return;
            }

            // Keyboard shortcuts
            if (e.altKey && key === "n") {
                e.preventDefault();
                nextWithAutoSave();
            }
            if (e.altKey && key === "v") {
                e.preventDefault();
                markForReviewAndNext();
            }

            if (!e.altKey && !ctrlOrMeta && ["1", "2", "3", "4"].includes(key)) {
                const idx = Number(key) - 1;
                const opt = activeQuestion?.options[idx];
                if (opt) {
                    e.preventDefault();
                    if (activeQuestion?.markingSchemeType === "ADV_MULTI_CORRECT") {
                        toggleMulti(opt.key);
                    } else {
                        setAnswer(opt.key);
                    }
                }
            }
        };

        window.addEventListener("contextmenu", onContextMenu);
        window.addEventListener("keydown", onKeyDown);

        return () => {
            window.removeEventListener("contextmenu", onContextMenu);
            window.removeEventListener("keydown", onKeyDown);
        };
    });

    // Heartbeat + flush outbox
    useEffect(() => {
        const t = window.setInterval(() => {
            const qid = activeQuestionIdRef.current;
            if (qid) {
                const local = timeByQidRef.current[qid] ?? 0;
                const synced = syncedTimeByQidRef.current[qid] ?? 0;
                const delta = Math.max(0, local - synced);
                if (delta > 0) {
                    syncedTimeByQidRef.current[qid] = local;
                    void safePost(
                        `/api/attempts/${attemptId}/responses`,
                        {
                            questionId: qid,
                            paletteStatus: paletteByQidRef.current[qid] ?? "VISITED_NOT_ANSWERED",
                            timeDeltaSeconds: delta,
                            action: "TIME_SYNC",
                        },
                        {
                            attemptId,
                            kind: "response",
                            payload: {
                                questionId: qid,
                                paletteStatus: paletteByQidRef.current[qid] ?? "VISITED_NOT_ANSWERED",
                                timeDeltaSeconds: delta,
                                action: "TIME_SYNC",
                            },
                        },
                    );
                }
            }

            logEvent("HEARTBEAT", qid ?? undefined, {
                timeLeftSeconds: timeLeftSecondsRef.current,
            });
            void flushOutbox();
        }, heartbeatIntervalMs);

        return () => window.clearInterval(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [attemptId, heartbeatIntervalMs]);

    // Snapshot debounce
    const snapshotTimer = useRef<number | null>(null);
    useEffect(() => {
        if (snapshotTimer.current) window.clearTimeout(snapshotTimer.current);
        snapshotTimer.current = window.setTimeout(() => {
            void persistSnapshot();
        }, 750);

        return () => {
            if (snapshotTimer.current) window.clearTimeout(snapshotTimer.current);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeQuestionId, paletteByQid, answersByQid, timeByQid]);

    useEffect(() => {
        const onOnline = () => void flushOutbox();
        window.addEventListener("online", onOnline);
        return () => window.removeEventListener("online", onOnline);
    }, []);

    const setAnswer = useCallback((value: unknown) => {
        if (!activeQuestionId) return;
        setAnswersByQid((prev) => ({ ...prev, [activeQuestionId]: value }));
        clearSaveNextNotice();
    }, [activeQuestionId, clearSaveNextNotice]);

    function toggleMulti(optionKey: string) {
        if (!activeQuestionId) return;
        const current = answersByQid[activeQuestionId];
        const arr = Array.isArray(current) ? current.map(String) : [];
        const next = new Set(arr);
        if (next.has(optionKey)) next.delete(optionKey);
        else next.add(optionKey);
        setAnswer(Array.from(next).sort());
    }

    const clearResponse = useCallback(() => {
        if (!activeQuestionId) return;

        setAnswersByQid((prev) => ({ ...prev, [activeQuestionId]: null }));
        setPaletteByQid((prev) => ({
            ...prev,
            [activeQuestionId]: "VISITED_NOT_ANSWERED",
        }));

        void safePost(
            `/api/attempts/${attemptId}/responses`,
            {
                questionId: activeQuestionId,
                selectedAnswer: null,
                paletteStatus: "VISITED_NOT_ANSWERED",
                timeDeltaSeconds: 0,
                action: "CLEAR_RESPONSE",
            },
            {
                attemptId,
                kind: "response",
                payload: {
                    questionId: activeQuestionId,
                    selectedAnswer: null,
                    paletteStatus: "VISITED_NOT_ANSWERED",
                    timeDeltaSeconds: 0,
                    action: "CLEAR_RESPONSE",
                },
            },
        );
    }, [activeQuestionId, attemptId]);

    function goToQuestion(questionId: string) {
        const prevQid = activeQuestionId;

        if (prevQid) {
            const local = timeByQid[prevQid] ?? 0;
            const synced = syncedTimeByQidRef.current[prevQid] ?? 0;
            const delta = Math.max(0, local - synced);
            if (delta > 0) {
                syncedTimeByQidRef.current[prevQid] = local;

                void safePost(
                    `/api/attempts/${attemptId}/responses`,
                    {
                        questionId: prevQid,
                        paletteStatus: paletteByQid[prevQid] ?? "VISITED_NOT_ANSWERED",
                        timeDeltaSeconds: delta,
                        action: "NAVIGATE",
                    },
                    {
                        attemptId,
                        kind: "response",
                        payload: {
                            questionId: prevQid,
                            paletteStatus: paletteByQid[prevQid] ?? "VISITED_NOT_ANSWERED",
                            timeDeltaSeconds: delta,
                            action: "NAVIGATE",
                        },
                    },
                );
            }
        }

        setActiveQuestionId(questionId);
        setPaletteByQid((prev) => ({
            ...prev,
            [questionId]: prev[questionId] === "NOT_VISITED" ? "VISITED_NOT_ANSWERED" : (prev[questionId] ?? "VISITED_NOT_ANSWERED"),
        }));
        clearSaveNextNotice();

        logEvent("QUESTION_LOAD", questionId);
    }

    function currentQuestionIndexInAll() {
        if (!activeQuestionId) return -1;
        return questions.findIndex((q) => q.id === activeQuestionId);
    }

    function currentQuestionIndexInActiveSubject() {
        if (!activeQuestionId) return -1;
        return questionsInActiveSubject.findIndex((q) => q.id === activeQuestionId);
    }

    function goNext() {
        if (activeSubjectId) {
            const idx = currentQuestionIndexInActiveSubject();
            const nextInSubject = questionsInActiveSubject[idx + 1];
            if (nextInSubject) {
                goToQuestion(nextInSubject.id);
                return;
            }

            const subjectIdx = orderedSubjectIds.findIndex((id) => id === activeSubjectId);
            const nextSubjectId = subjectIdx >= 0 ? orderedSubjectIds[subjectIdx + 1] : undefined;
            if (nextSubjectId) {
                const firstInNextSubject = questions.find((q) => q.subject.id === nextSubjectId);
                if (firstInNextSubject) {
                    setActiveSubjectId(nextSubjectId);
                    goToQuestion(firstInNextSubject.id);
                }
            }
            return;
        }

        const idx = currentQuestionIndexInAll();
        const next = questions[idx + 1];
        if (next) goToQuestion(next.id);
    }

    function goPrev() {
        if (activeSubjectId) {
            const idx = currentQuestionIndexInActiveSubject();
            const prevInSubject = questionsInActiveSubject[idx - 1];
            if (prevInSubject) {
                goToQuestion(prevInSubject.id);
                return;
            }

            const subjectIdx = orderedSubjectIds.findIndex((id) => id === activeSubjectId);
            const previousSubjectId = subjectIdx > 0 ? orderedSubjectIds[subjectIdx - 1] : undefined;
            if (previousSubjectId) {
                const lastInPreviousSubject = [...questions].reverse().find((q) => q.subject.id === previousSubjectId);
                if (lastInPreviousSubject) {
                    setActiveSubjectId(previousSubjectId);
                    goToQuestion(lastInPreviousSubject.id);
                }
            }
            return;
        }

        const idx = currentQuestionIndexInAll();
        const prev = questions[idx - 1];
        if (prev) goToQuestion(prev.id);
    }

    function nextWithAutoSave() {
        if (!activeQuestionId) {
            goNext();
            return;
        }

        const answer = answersByQid[activeQuestionId] ?? null;
        const hasAnswer =
            Array.isArray(answer)
                ? answer.length > 0
                : answer != null && !(typeof answer === "string" && answer.trim() === "");

        if (hasAnswer) {
            const local = timeByQid[activeQuestionId] ?? 0;
            const synced = syncedTimeByQidRef.current[activeQuestionId] ?? 0;
            const delta = Math.max(0, local - synced);
            syncedTimeByQidRef.current[activeQuestionId] = local;

            const paletteStatus: PaletteStatus = "ANSWERED_SAVED";
            setPaletteByQid((prev) => ({ ...prev, [activeQuestionId]: paletteStatus }));

            void safePost(
                `/api/attempts/${attemptId}/responses`,
                {
                    questionId: activeQuestionId,
                    selectedAnswer: answer,
                    paletteStatus,
                    timeDeltaSeconds: delta,
                    action: "SAVE_NEXT",
                },
                {
                    attemptId,
                    kind: "response",
                    payload: {
                        questionId: activeQuestionId,
                        selectedAnswer: answer,
                        paletteStatus,
                        timeDeltaSeconds: delta,
                        action: "SAVE_NEXT",
                    },
                },
            );
        }

        clearSaveNextNotice();
        goNext();
    }

    function saveAndNext(advance = true) {
        if (!activeQuestionId) return;
        const answer = answersByQid[activeQuestionId] ?? null;

        const hasAnswer =
            Array.isArray(answer)
                ? answer.length > 0
                : answer != null && !(typeof answer === "string" && answer.trim() === "");

        if (!hasAnswer) {
            showSaveNextNotice(advance
                ? "Please select an option before Save & Next. If you want to skip, use Mark for Review & Next."
                : "Please select an option before saving.");
            return;
        }

        clearSaveNextNotice();

        const local = timeByQid[activeQuestionId] ?? 0;
        const synced = syncedTimeByQidRef.current[activeQuestionId] ?? 0;
        const delta = Math.max(0, local - synced);
        syncedTimeByQidRef.current[activeQuestionId] = local;

        const paletteStatus: PaletteStatus = hasAnswer
            ? "ANSWERED_SAVED"
            : "VISITED_NOT_ANSWERED";

        setPaletteByQid((prev) => ({ ...prev, [activeQuestionId]: paletteStatus }));

        void safePost(
            `/api/attempts/${attemptId}/responses`,
            {
                questionId: activeQuestionId,
                selectedAnswer: answer,
                paletteStatus,
                timeDeltaSeconds: delta,
                action: "SAVE_NEXT",
            },
            {
                attemptId,
                kind: "response",
                payload: {
                    questionId: activeQuestionId,
                    selectedAnswer: answer,
                    paletteStatus,
                    timeDeltaSeconds: delta,
                    action: "SAVE_NEXT",
                },
            },
        );

        if (advance) goNext();
    }

    function markForReviewAndNext() {
        if (!activeQuestionId) return;
        const answer = answersByQid[activeQuestionId] ?? null;

        const local = timeByQid[activeQuestionId] ?? 0;
        const synced = syncedTimeByQidRef.current[activeQuestionId] ?? 0;
        const delta = Math.max(0, local - synced);
        syncedTimeByQidRef.current[activeQuestionId] = local;

        const hasAnswer =
            Array.isArray(answer)
                ? answer.length > 0
                : answer != null && !(typeof answer === "string" && answer.trim() === "");

        const paletteStatus: PaletteStatus = hasAnswer
            ? "ANSWERED_MARKED_FOR_REVIEW"
            : "MARKED_FOR_REVIEW";

        setPaletteByQid((prev) => ({ ...prev, [activeQuestionId]: paletteStatus }));

        void safePost(
            `/api/attempts/${attemptId}/responses`,
            {
                questionId: activeQuestionId,
                selectedAnswer: answer,
                paletteStatus,
                timeDeltaSeconds: delta,
                action: "MARK_REVIEW_NEXT",
            },
            {
                attemptId,
                kind: "response",
                payload: {
                    questionId: activeQuestionId,
                    selectedAnswer: answer,
                    paletteStatus,
                    timeDeltaSeconds: delta,
                    action: "MARK_REVIEW_NEXT",
                },
            },
        );

        goNext();
    }

    async function submit() {
        if (submittingRef.current) return;
        submittingRef.current = true;
        setSubmitting(true);
        try {
            if (activeQuestionId) {
                const local = timeByQid[activeQuestionId] ?? 0;
                const synced = syncedTimeByQidRef.current[activeQuestionId] ?? 0;
                const delta = Math.max(0, local - synced);
                if (delta > 0) {
                    syncedTimeByQidRef.current[activeQuestionId] = local;
                    await apiPost(`/api/attempts/${attemptId}/responses`, {
                        questionId: activeQuestionId,
                        paletteStatus: paletteByQid[activeQuestionId] ?? "VISITED_NOT_ANSWERED",
                        timeDeltaSeconds: delta,
                        action: "TIME_SYNC",
                    });
                }
            }
            await apiPost(`/api/attempts/${attemptId}/submit`, {});

            // Wait briefly so report generation/evaluation settles before redirecting.
            await waitForReportReady(attemptId);
            window.location.assign(reportPath);
        } catch (err) {
            const msg = err instanceof Error ? err.message : "";

            // Already submitted: move to report once endpoint is reachable.
            if (/^409\b/.test(msg)) {
                await waitForReportReady(attemptId);
                window.location.assign(reportPath);
                return;
            }

            await enqueueOutbox({ attemptId, kind: "submit", payload: {} });

            const ready = await waitForReportReady(attemptId);
            if (ready) {
                window.location.assign(reportPath);
                return;
            }

            setLoadError("Submit is taking longer than expected. Please wait a few seconds and try again.");
        } finally {
            submittingRef.current = false;
            setSubmitting(false);
        }
    }

    function enterFullscreenMode() {
        if (document.fullscreenElement || fullscreenRequestInFlightRef.current) return;

        type FullscreenCandidate = HTMLElement & {
            webkitRequestFullscreen?: () => Promise<void> | void;
            mozRequestFullScreen?: () => Promise<void> | void;
            msRequestFullscreen?: () => Promise<void> | void;
        };

        const candidates: FullscreenCandidate[] = [
            document.documentElement as FullscreenCandidate,
            document.body as FullscreenCandidate,
        ].filter(Boolean);

        for (const el of candidates) {
            try {
                const fn =
                    el.requestFullscreen ??
                    el.webkitRequestFullscreen ??
                    el.mozRequestFullScreen ??
                    el.msRequestFullscreen;
                if (!fn) continue;

                const result = fn.call(el);
                if (result && typeof (result as Promise<void>).catch === "function") {
                    fullscreenRequestInFlightRef.current = true;
                    void (result as Promise<void>)
                        .catch(() => {
                            // Browser may block fullscreen without a trusted gesture.
                        })
                        .finally(() => {
                            fullscreenRequestInFlightRef.current = false;
                        });
                }
                return;
            } catch {
                // Try next candidate if available.
            }
        }
    }

    function exitFullscreenMode() {
        if (!document.fullscreenElement || fullscreenRequestInFlightRef.current) return;

        const doc = document as Document & {
            webkitExitFullscreen?: () => Promise<void> | void;
            mozCancelFullScreen?: () => Promise<void> | void;
            msExitFullscreen?: () => Promise<void> | void;
        };

        const exitFn =
            doc.exitFullscreen ??
            doc.webkitExitFullscreen ??
            doc.mozCancelFullScreen ??
            doc.msExitFullscreen;

        if (!exitFn) return;

        try {
            const result = exitFn.call(doc);
            if (result && typeof (result as Promise<void>).catch === "function") {
                fullscreenRequestInFlightRef.current = true;
                void (result as Promise<void>)
                    .catch(() => {
                        // Ignore browser-specific exit failures.
                    })
                    .finally(() => {
                        fullscreenRequestInFlightRef.current = false;
                    });
            }
        } catch {
            // Ignore browser-specific exit failures.
        }
    }

    if (loading) {
        return (
            <div className="min-h-screen flex items-center justify-center">
                <div className="text-sm opacity-70">Loading attempt…</div>
            </div>
        );
    }

    if (loadError) {
        return (
            <div className="min-h-screen flex flex-col items-center justify-center gap-4 px-4 text-center">
                <div className="max-w-md rounded-2xl border p-5" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                    <div className="text-base font-semibold">Unable to load exam</div>
                    <div className="mt-1 text-sm text-tone-danger">{loadError}</div>
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                        <button
                            type="button"
                            onClick={() => window.location.reload()}
                            className="inline-flex h-9 items-center justify-center rounded-full border px-4 text-xs font-semibold ui-click"
                            style={{
                                borderColor: "rgba(59, 130, 246, 0.5)",
                                background: "linear-gradient(135deg, rgba(37,99,235,0.95), rgba(14,165,233,0.9))",
                                color: "#e0f2fe",
                            }}
                        >
                            Retry
                        </button>
                        <Link
                            href="/"
                            className="inline-flex h-9 items-center justify-center rounded-full border px-4 text-xs ui-click"
                            style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                        >
                            ← Back to Home
                        </Link>
                    </div>
                </div>
            </div>
        );
    }

    const paletteContent = (
        <>
            <div className="exam-palette-progress rounded-xl border p-2.5" style={{ borderColor: "var(--border)", background: "var(--muted)" }}>
                <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium">Progress</span>
                    <span className="opacity-75">{progressPercent}% · {markedCount} marked</span>
                </div>
                <div className="mt-2 h-1.5 w-full rounded-full" style={{ background: "rgba(148, 163, 184, 0.25)" }}>
                    <div
                        className="h-1.5 rounded-full"
                        style={{
                            width: `${progressPercent}%`,
                            background: "linear-gradient(135deg, rgba(37,99,235,0.95), rgba(14,165,233,0.9))",
                        }}
                    />
                </div>
            </div>

            <div className="exam-palette-subjects mt-2.5 grid grid-cols-3 gap-1.5">
                {subjects.map((subject) => {
                    const active = activeSubjectId === subject.id;
                    const activeTone = subject.id === 1
                        ? "bg-sky-600/80 text-sky-50"
                        : subject.id === 2
                            ? "bg-emerald-600/80 text-emerald-50"
                            : "bg-amber-500/85 text-amber-950";
                    return (
                        <button
                            key={subject.id}
                            type="button"
                            className={`inline-flex min-h-9 w-full items-center justify-center rounded-full border px-1.5 text-[11px] whitespace-nowrap ui-click transition-colors ${active
                                ? `font-semibold ring-2 ring-white/35 ${activeTone}`
                                : "opacity-85 bg-[var(--muted)] text-[var(--foreground)] hover:opacity-100"
                                }`}
                            style={{ borderColor: "var(--border)" }}
                            onClick={() => {
                                setPaletteOpen(false);
                                setActiveSubjectId(subject.id);
                                const firstInSubject = questions.find((question) => question.subject.id === subject.id);
                                if (firstInSubject && firstInSubject.id !== activeQuestionId) goToQuestion(firstInSubject.id);
                            }}
                        >
                            {subject.name}
                        </button>
                    );
                })}
            </div>

            <div className="mt-2.5">
                <QuestionPalette
                    questions={questionsInActiveSubject}
                    paletteByQid={paletteByQid}
                    activeQuestionId={activeQuestionId}
                    onPick={(questionId) => {
                        setPaletteOpen(false);
                        setActiveSubjectId(
                            questions.find((question) => question.id === questionId)?.subject.id ?? activeSubjectId,
                        );
                        goToQuestion(questionId);
                    }}
                />
            </div>
        </>
    );

    return (
        <MathJaxContext config={mathjaxConfig}>
            <div className="exam-app-shell min-h-[100dvh] flex flex-col lg:h-[100dvh] lg:min-h-0 lg:overflow-hidden">
                <header
                    className="exam-topbar sticky top-0 z-50 hidden shrink-0 border-b backdrop-blur-md sm:block"
                    style={{
                        borderColor: "var(--border)",
                        background: "color-mix(in srgb, var(--background) 88%, transparent)",
                    }}
                >
                    <div className="max-w-[1680px] mx-auto px-3 sm:px-6 py-1.5">
                        <div className="rounded-xl px-1 py-0.5">
                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                                <div className="min-w-0 sm:flex-1">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <div className="text-base sm:text-lg font-semibold truncate">{testTitle}</div>
                                    </div>
                                    <div className="mt-1.5 grid grid-cols-3 items-center gap-1 sm:hidden">
                                        <span className="inline-flex min-w-0 items-center justify-center h-8 rounded-full border px-0.5 text-[10px] whitespace-nowrap" style={{ borderColor: "var(--border)", background: "var(--muted)" }}>
                                            Answered {answeredCount}/{totalQuestions || "-"}
                                        </span>
                                        <div
                                            className="inline-flex min-w-0 items-center justify-center h-8 rounded-full border px-0.5 text-[10px] font-mono whitespace-nowrap"
                                            style={{
                                                borderColor: timeLeftSeconds <= 10 * 60 ? "var(--danger-border)" : "var(--border)",
                                                background: timeLeftSeconds <= 10 * 60 ? "var(--danger-bg-strong)" : "var(--muted)",
                                                color: timeLeftSeconds <= 10 * 60 ? "var(--danger-fg)" : undefined,
                                            }}
                                        >
                                            {formatTime(timeLeftSeconds)}
                                        </div>
                                        <button
                                            className="inline-flex min-w-0 items-center justify-center h-8 rounded-full border px-0.5 text-[10px] font-medium ui-click whitespace-nowrap"
                                            style={{
                                                borderColor: "var(--warning-border)",
                                                background: "var(--warning-bg-strong)",
                                                color: "var(--warning-fg)",
                                            }}
                                            onClick={() => setSubmitConfirmOpen(true)}
                                            disabled={submitting || submitConfirmOpen}
                                        >
                                            Submit
                                        </button>
                                    </div>
                                    <div className="mt-1 hidden sm:flex flex-wrap items-center gap-2 text-[11px]">
                                        <span className="inline-flex items-center justify-center h-6 rounded-full border px-2.5" style={{ borderColor: "var(--border)", background: "var(--muted)" }}>
                                            Answered {answeredCount}/{totalQuestions || "-"}
                                        </span>
                                    </div>
                                </div>

                                    <div className="hidden sm:flex items-center flex-wrap justify-end gap-2 sm:gap-3 self-start sm:self-auto shrink-0 max-w-full">
                                    <div
                                        className="inline-flex items-center justify-center h-8 rounded-full border px-3 text-[11px] sm:text-sm font-mono shrink-0 whitespace-nowrap"
                                        style={{
                                            borderColor: timeLeftSeconds <= 10 * 60 ? "var(--danger-border)" : "var(--border)",
                                            background: timeLeftSeconds <= 10 * 60 ? "var(--danger-bg-strong)" : "var(--muted)",
                                            color: timeLeftSeconds <= 10 * 60 ? "var(--danger-fg)" : undefined,
                                        }}
                                    >
                                        ⏱ {formatTime(timeLeftSeconds)}
                                    </div>
                                    <ThemeToggle />
                                    <button
                                        className="inline-flex items-center justify-center h-8 rounded-full border px-3 text-[11px] sm:text-xs ui-click shrink-0 whitespace-nowrap"
                                        style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                        onClick={() => {
                                            if (isFullscreen) exitFullscreenMode();
                                            else enterFullscreenMode();
                                        }}
                                        disabled={fullscreenRequestInFlightRef.current}
                                    >
                                        {isFullscreen ? "Exit Fullscreen" : "Enter Fullscreen"}
                                    </button>
                                    <button
                                        className="inline-flex items-center justify-center h-8 rounded-full border px-3 text-[11px] sm:text-xs font-medium ui-click shrink-0 whitespace-nowrap"
                                        style={{
                                            borderColor: "var(--warning-border)",
                                            background: "var(--warning-bg-strong)",
                                            color: "var(--warning-fg)",
                                        }}
                                        onClick={() => setSubmitConfirmOpen(true)}
                                        disabled={submitting || submitConfirmOpen}
                                    >
                                        Submit
                                    </button>
                                    <span
                                        className="inline-flex items-center justify-center h-8 rounded-full border px-3 text-[11px] sm:text-xs whitespace-nowrap shrink-0"
                                        style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                    >
                                        {studentFirstName}
                                    </span>
                                </div>
                            </div>
                        </div>
                    </div>
                </header>

                <div
                    className={`exam-app-content flex-1 transition lg:min-h-0 lg:overflow-hidden ${submitConfirmOpen ? "blur-sm pointer-events-none select-none" : ""}`}
                >
                    <div className="exam-app-frame max-w-[1680px] mx-auto w-full px-3 sm:px-6 py-2 sm:py-3 lg:h-full">
                        <div className="exam-app-grid grid grid-cols-1 gap-3 lg:h-full lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_280px]">
                            <main className="exam-question-panel relative flex h-[calc(100dvh-1rem)] min-h-96 min-w-0 flex-col rounded-2xl border p-3 sm:h-[calc(100dvh-7rem)] sm:p-4 lg:h-full lg:min-h-0" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                                <div
                                    ref={questionContentRef}
                                    className="exam-question-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain pb-3"
                                >
                                    {activeQuestion ? (
                                        <QuestionView
                                            attemptId={attemptId}
                                            questionNumber={
                                                Math.max(0, questions.findIndex((q) => q.id === activeQuestion.id)) +
                                                1
                                            }
                                            question={activeQuestion}
                                            answer={answersByQid[activeQuestion.id] ?? null}
                                            paletteStatus={paletteByQid[activeQuestion.id] ?? "NOT_VISITED"}
                                            timerLabel={formatTime(timeLeftSeconds)}
                                            timerUrgent={timeLeftSeconds <= 10 * 60}
                                            onSetAnswer={setAnswer}
                                        />
                                    ) : (
                                        <div className="text-sm opacity-70">No question loaded.</div>
                                    )}
                                </div>

                                <div
                                    className="exam-bottom-actions z-20 -mx-3 shrink-0 border-t px-3 pt-3 sm:-mx-4 sm:px-4"
                                    style={{
                                        borderColor: "var(--border)",
                                        background: "color-mix(in srgb, var(--card) 94%, transparent)",
                                        paddingBottom: "calc(0.375rem + env(safe-area-inset-bottom))",
                                        backdropFilter: "blur(12px)",
                                    }}
                                >
                                    <div className="exam-mobile-action-buttons hidden grid-cols-7 gap-1.5 sm:hidden">
                                        <button
                                            className="col-span-2 inline-flex min-h-9 min-w-0 items-center justify-center rounded-full border px-1 text-[10px] whitespace-nowrap ui-click"
                                            style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                            onClick={goPrev}
                                            disabled={isFirstQuestion}
                                        >
                                            Previous
                                        </button>
                                        <button
                                            className="col-span-2 inline-flex min-h-9 min-w-0 items-center justify-center rounded-full border px-1 text-[10px] font-semibold whitespace-nowrap ui-click"
                                            style={{
                                                borderColor: "rgba(59, 130, 246, 0.5)",
                                                background: "linear-gradient(135deg, rgba(37,99,235,0.95), rgba(14,165,233,0.9))",
                                                color: "#e0f2fe",
                                            }}
                                            onClick={() => saveAndNext(!isLastQuestion)}
                                        >
                                            {isLastQuestion ? "Save" : "Save & Next"}
                                        </button>
                                        <button
                                            className="col-span-2 inline-flex min-h-9 min-w-0 items-center justify-center rounded-full border px-1 text-[10px] whitespace-nowrap ui-click"
                                            style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                            onClick={nextWithAutoSave}
                                            disabled={isLastQuestion}
                                            title="Save an answer if selected, or leave unanswered and continue"
                                        >
                                            Next / Skip
                                        </button>
                                        <MobilePaletteToggle expanded={paletteOpen} onClick={() => setPaletteOpen((open) => !open)} />
                                        <button
                                            className="col-span-2 inline-flex min-h-9 min-w-0 items-center justify-center rounded-full border px-1 text-[10px] whitespace-nowrap ui-click"
                                            style={{ borderColor: "var(--warning-border)", background: "var(--warning-bg)", color: "var(--warning-fg)" }}
                                            onClick={markForReviewAndNext}
                                        >
                                            Mark & Next
                                        </button>
                                        <button
                                            className="col-span-2 inline-flex min-h-9 min-w-0 items-center justify-center rounded-full border px-1 text-[10px] whitespace-nowrap ui-click"
                                            style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                            onClick={clearResponse}
                                        >
                                            Clear
                                        </button>
                                        <button
                                            className="col-span-3 inline-flex min-h-9 min-w-0 items-center justify-center rounded-full border px-1 text-[10px] font-medium whitespace-nowrap ui-click"
                                            style={{ borderColor: "var(--warning-border)", background: "var(--warning-bg-strong)", color: "var(--warning-fg)" }}
                                            onClick={() => setSubmitConfirmOpen(true)}
                                            disabled={submitting || submitConfirmOpen}
                                        >
                                            Submit test
                                        </button>
                                    </div>

                                    <div className="exam-desktop-action-buttons hidden sm:flex flex-wrap gap-2">
                                        <button
                                            className="inline-flex min-h-9 items-center justify-center rounded-full border px-3 text-sm whitespace-nowrap ui-click"
                                            style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                            onClick={goPrev}
                                            disabled={isFirstQuestion}
                                        >
                                            Previous
                                        </button>
                                        <button
                                            className="inline-flex min-h-9 items-center justify-center rounded-full border px-3 text-sm font-semibold whitespace-nowrap ui-click"
                                            style={{
                                                borderColor: "rgba(59, 130, 246, 0.5)",
                                                background: "linear-gradient(135deg, rgba(37,99,235,0.95), rgba(14,165,233,0.9))",
                                                color: "#e0f2fe",
                                            }}
                                            onClick={() => saveAndNext(!isLastQuestion)}
                                        >
                                            {isLastQuestion ? "Save" : "Save & Next"}
                                        </button>
                                        <button
                                            className="inline-flex min-h-9 items-center justify-center rounded-full border px-3 text-sm whitespace-nowrap ui-click"
                                            style={{ borderColor: "var(--warning-border)", background: "var(--warning-bg)", color: "var(--warning-fg)" }}
                                            onClick={markForReviewAndNext}
                                        >
                                            Mark for Review & Next
                                        </button>
                                        <button
                                            className="inline-flex min-h-9 items-center justify-center rounded-full border px-3 text-sm whitespace-nowrap ui-click"
                                            style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                            onClick={clearResponse}
                                        >
                                            Clear Response
                                        </button>
                                        <button
                                            className="inline-flex min-h-9 items-center justify-center rounded-full border px-3 text-sm whitespace-nowrap ui-click"
                                            style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                            onClick={nextWithAutoSave}
                                            disabled={isLastQuestion}
                                            title="Save an answer if selected, or leave unanswered and continue"
                                        >
                                            Next / Skip
                                        </button>
                                    </div>
                                </div>
                                {saveNextNotice ? (
                                    <div className="exam-save-next-notice" role="alert">
                                        {saveNextNotice}
                                    </div>
                                ) : null}
                            </main>

                            <aside
                                className="exam-desktop-palette max-h-[70dvh] min-w-0 overflow-y-auto rounded-2xl border p-3 lg:h-full lg:max-h-full"
                                style={{ borderColor: "var(--border)", background: "var(--card)" }}
                            >
                                <h2 className="mb-2 text-sm font-semibold">Question palette</h2>
                                {paletteContent}
                            </aside>
                        </div>
                    </div>
                </div>

                <MobileQuestionPaletteSheet open={paletteOpen} onClose={() => setPaletteOpen(false)}>
                    {paletteContent}
                </MobileQuestionPaletteSheet>

                {submitConfirmOpen ? (
                    <div
                        className="fixed inset-0 z-50 flex items-center justify-center p-4"
                        style={{ background: "rgba(0,0,0,0.45)" }}
                        role="dialog"
                        aria-modal="true"
                        aria-label="Submit confirmation"
                    >
                        <div
                            className="w-full max-w-sm rounded-2xl border p-4 sm:p-5"
                            style={{ borderColor: "var(--border)", background: "var(--card)" }}
                        >
                            <div className="text-base font-semibold">Submit Test?</div>
                            <div className="mt-1 text-sm opacity-70">
                                Once submitted, you cannot change your answers.
                            </div>

                            <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                                <div className="rounded-xl border p-2" style={{ borderColor: "var(--border)", background: "var(--muted)" }}>
                                    <div className="opacity-70">Answered</div>
                                    <div className="mt-0.5 text-sm font-semibold text-tone-success">{answeredCount}</div>
                                </div>
                                <div className="rounded-xl border p-2" style={{ borderColor: "var(--border)", background: "var(--muted)" }}>
                                    <div className="opacity-70">Unanswered</div>
                                    <div className="mt-0.5 text-sm font-semibold">{Math.max(0, totalQuestions - answeredCount)}</div>
                                </div>
                                <div className="rounded-xl border p-2" style={{ borderColor: "var(--border)", background: "var(--muted)" }}>
                                    <div className="opacity-70">Marked</div>
                                    <div className="mt-0.5 text-sm font-semibold text-tone-violet">{markedCount}</div>
                                </div>
                            </div>

                            <div className="mt-4 flex items-center justify-end gap-2">
                                <button
                                    type="button"
                                    className="inline-flex items-center justify-center h-9 rounded-full border px-3.5 text-xs whitespace-nowrap ui-click"
                                    style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                    onClick={() => setSubmitConfirmOpen(false)}
                                    disabled={submitting}
                                >
                                    Resume test
                                </button>
                                <button
                                    type="button"
                                    className="inline-flex items-center justify-center h-9 rounded-full border px-4 text-xs font-semibold whitespace-nowrap ui-click"
                                    style={{
                                        borderColor: "rgba(59, 130, 246, 0.55)",
                                        background: "linear-gradient(135deg, rgba(37,99,235,0.95), rgba(14,165,233,0.9))",
                                        color: "#e0f2fe",
                                    }}
                                    onClick={() => {
                                        void submit();
                                    }}
                                    disabled={submitting}
                                >
                                    {submitting ? "Submitting…" : "Confirm Submit"}
                                </button>
                            </div>
                        </div>
                    </div>
                ) : null}
            </div>
        </MathJaxContext>
    );
}
