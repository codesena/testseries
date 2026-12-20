"use client";

import Link from "next/link";
import { MathJaxContext } from "better-react-mathjax";
import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPost } from "@/lib/api";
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
import { areReportAssetsReady, preloadReportAssets, prepareReportForPrint } from "@/lib/report-print";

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

type ImportantQuestionItem = {
    questionId: string;
    attemptId: string | null;
    testId: string | null;
    paperTitle: string;
    questionNumber: number | null;
    note: string | null;
    createdAt: string;
    updatedAt: string;
    subjectId: number;
    subject: string;
    topicName: string;
    questionText: string;
    imageUrls: string[] | null;
    imageSvg: string | null;
    options: QuestionOption[];
    markingSchemeType: string;
    correctAnswer: unknown;
    selectedAnswer: unknown;
    attempted: boolean | null;
    correct: boolean | null;
    marks: number | null;
    timeSpentSeconds: number | null;
};

type GroupByMode = "subject" | "chapter" | "paper" | "recent";

const SUBJECT_ORDER = new Map([
    ["Physics", 0],
    ["Chemistry", 1],
    ["Mathematics", 2],
]);

function compareSubjects(a: string, b: string) {
    const rankA = SUBJECT_ORDER.get(a) ?? 99;
    const rankB = SUBJECT_ORDER.get(b) ?? 99;
    if (rankA !== rankB) return rankA - rankB;
    return a.localeCompare(b);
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

export function ImportantQuestionsClient({ isAdmin = false }: { isAdmin?: boolean }) {
    const studentHomeHref = isAdmin ? "/?view=student" : "/";
    const [items, setItems] = useState<ImportantQuestionItem[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [groupBy, setGroupBy] = useState<GroupByMode>("subject");
    const [subjectFilter, setSubjectFilter] = useState<string>("all");
    const [chapterFilter, setChapterFilter] = useState<string>("all");
    const [paperFilter, setPaperFilter] = useState<string>("all");
    const [searchQuery, setSearchQuery] = useState<string>("");
    const [showAnswers, setShowAnswers] = useState<boolean>(true);
    const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
    const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

    // Inline note editing state
    const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
    const [draftNote, setDraftNote] = useState<string>("");
    const [savingId, setSavingId] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [removedUndo, setRemovedUndo] = useState<ImportantQuestionItem | null>(null);

    // Print / PDF export state
    const [exporting, setExporting] = useState(false);
    const [mobilePdfReady, setMobilePdfReady] = useState(false);
    const [exportMsg, setExportMsg] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const res = await apiGet<{ items: ImportantQuestionItem[] }>("/api/important-questions");
                if (!cancelled) {
                    setItems(res.items);
                    setError(null);
                }
            } catch (e) {
                const msg = e instanceof Error ? e.message : "Failed to load important questions";
                if (msg.startsWith("401")) {
                    window.location.href = "/login";
                    return;
                }
                if (!cancelled) setError(msg);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        if (!items || items.length === 0) return;
        const timer = window.setTimeout(() => {
            preloadReportAssets(".report-print-root");
        }, 300);
        return () => window.clearTimeout(timer);
    }, [items]);

    useEffect(() => {
        const onBeforePrint = () => {
            setMobilePdfReady(false);
            setExportMsg("Print dialog opened. Choose Save as PDF.");
        };
        window.addEventListener("beforeprint", onBeforePrint);
        return () => window.removeEventListener("beforeprint", onBeforePrint);
    }, []);

    const allItems = useMemo(() => items ?? [], [items]);

    const subjectCounts = useMemo(() => {
        const map = new Map<string, number>();
        for (const item of allItems) {
            map.set(item.subject, (map.get(item.subject) ?? 0) + 1);
        }
        return Array.from(map.entries())
            .sort(([a], [b]) => compareSubjects(a, b))
            .map(([name, count]) => ({ name, count }));
    }, [allItems]);

    const chapterOptions = useMemo(() => {
        const scoped = allItems.filter((item) => (
            (subjectFilter === "all" || item.subject === subjectFilter) &&
            (paperFilter === "all" || item.paperTitle === paperFilter)
        ));
        const map = new Map<string, number>();
        for (const item of scoped) {
            map.set(item.topicName, (map.get(item.topicName) ?? 0) + 1);
        }
        return Array.from(map.entries())
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([name, count]) => ({ name, count }));
    }, [allItems, subjectFilter, paperFilter]);

    const paperOptions = useMemo(() => {
        const map = new Map<string, number>();
        for (const item of allItems) {
            map.set(item.paperTitle, (map.get(item.paperTitle) ?? 0) + 1);
        }
        return Array.from(map.entries())
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([name, count]) => ({ name, count }));
    }, [allItems]);

    const totalChapters = useMemo(
        () => new Set(allItems.map((i) => `${i.subject}::${i.topicName}`)).size,
        [allItems],
    );

    const totalPapers = useMemo(
        () => new Set(allItems.map((i) => i.paperTitle)).size,
        [allItems],
    );

    const filteredItems = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return allItems.filter((item) => {
            if (subjectFilter !== "all" && item.subject !== subjectFilter) return false;
            if (chapterFilter !== "all" && item.topicName !== chapterFilter) return false;
            if (paperFilter !== "all" && item.paperTitle !== paperFilter) return false;
            if (q) {
                const hay = [
                    item.questionText,
                    item.note ?? "",
                    item.topicName,
                    item.subject,
                    item.paperTitle,
                ]
                    .join(" ")
                    .toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [allItems, subjectFilter, chapterFilter, paperFilter, searchQuery]);

    const groups = useMemo(() => {
        if (groupBy === "recent") {
            const sorted = [...filteredItems].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
            return [{ key: "recent", title: "Recently marked", subtitle: null as string | null, items: sorted }];
        }

        const bucket = new Map<string, ImportantQuestionItem[]>();
        for (const item of filteredItems) {
            const key = groupBy === "subject"
                ? item.subject
                : groupBy === "chapter"
                    ? item.topicName
                    : item.paperTitle;
            const list = bucket.get(key) ?? [];
            list.push(item);
            bucket.set(key, list);
        }

        const entries = Array.from(bucket.entries());
        if (groupBy === "subject") {
            entries.sort(([a], [b]) => compareSubjects(a, b));
        } else if (groupBy === "chapter") {
            entries.sort(([a, listA], [b, listB]) => {
                if (listB.length !== listA.length) return listB.length - listA.length;
                return a.localeCompare(b);
            });
        } else {
            entries.sort(([a], [b]) => a.localeCompare(b));
        }

        return entries.map(([key, list]) => {
            const subtitle = groupBy === "chapter"
                ? Array.from(new Set(list.map((i) => i.subject))).sort(compareSubjects).join(", ")
                : null;
            return {
                key: `${groupBy}::${key}`,
                title: key,
                subtitle,
                items: list,
            };
        });
    }, [filteredItems, groupBy]);

    const hasActiveFilters =
        subjectFilter !== "all" ||
        chapterFilter !== "all" ||
        paperFilter !== "all" ||
        searchQuery.trim() !== "";

    function resetFilters() {
        setSubjectFilter("all");
        setChapterFilter("all");
        setPaperFilter("all");
        setSearchQuery("");
    }

    function triggerPrintNow() {
        setMobilePdfReady(false);
        setExportMsg("Opening print dialog… Choose Save as PDF.");
        window.print();
    }

    async function exportPdf() {
        if (exporting) return;
        if (mobilePdfReady || areReportAssetsReady(".report-print-root")) {
            triggerPrintNow();
            return;
        }
        const startedAt = Date.now();
        setExporting(true);
        setExportMsg("Preparing PDF: loading images and math…");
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
            setMobilePdfReady(true);
            setExportMsg("PDF is ready. Tap Open PDF to show your phone's Save as PDF dialog.");
        } catch {
            setMobilePdfReady(true);
            setExportMsg("Tap Open PDF to open print options and Save as PDF.");
        } finally {
            setExporting(false);
        }
    }

    async function saveNote(item: ImportantQuestionItem) {
        if (savingId) return;
        setSavingId(item.questionId);
        setActionError(null);
        try {
            const res = await apiPost<{
                ok: boolean;
                mark: { note: string | null; updatedAt: string };
            }>("/api/important-questions", {
                questionId: item.questionId,
                attemptId: item.attemptId,
                note: draftNote,
            });
            setItems((prev) =>
                (prev ?? []).map((row) =>
                    row.questionId === item.questionId
                        ? { ...row, note: res.mark.note, updatedAt: res.mark.updatedAt }
                        : row,
                ),
            );
            setEditingNoteId(null);
            setDraftNote("");
        } catch (e) {
            setActionError(e instanceof Error ? e.message : "Could not save note.");
        } finally {
            setSavingId(null);
        }
    }

    async function removeMark(item: ImportantQuestionItem) {
        if (savingId) return;
        setSavingId(item.questionId);
        setActionError(null);
        try {
            const res = await fetch(`/api/important-questions?questionId=${encodeURIComponent(item.questionId)}`, {
                method: "DELETE",
            });
            if (!res.ok) {
                const text = await res.text().catch(() => "");
                throw new Error(text || `Failed to remove question (${res.status})`);
            }
            setItems((prev) => (prev ?? []).filter((row) => row.questionId !== item.questionId));
            setRemovedUndo(item);
            if (editingNoteId === item.questionId) {
                setEditingNoteId(null);
                setDraftNote("");
            }
        } catch (e) {
            setActionError(e instanceof Error ? e.message : "Could not remove question.");
        } finally {
            setSavingId(null);
        }
    }

    async function undoRemove() {
        if (!removedUndo || savingId) return;
        const restore = removedUndo;
        setSavingId(restore.questionId);
        setActionError(null);
        try {
            const res = await apiPost<{
                ok: boolean;
                mark: { note: string | null; updatedAt: string };
            }>("/api/important-questions", {
                questionId: restore.questionId,
                attemptId: restore.attemptId,
                note: restore.note,
            });
            setItems((prev) => [
                { ...restore, note: res.mark.note, updatedAt: res.mark.updatedAt },
                ...(prev ?? []).filter((row) => row.questionId !== restore.questionId),
            ]);
            setRemovedUndo(null);
        } catch (e) {
            setActionError(e instanceof Error ? e.message : "Could not restore question.");
        } finally {
            setSavingId(null);
        }
    }

    if (error) {
        return (
            <div className="min-h-screen flex items-center justify-center px-4">
                <div className="max-w-md rounded-2xl border p-5 text-center" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                    <div className="text-base font-semibold">Could not load Important Questions</div>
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
                        <Link href={studentHomeHref} className={slimHeaderPillClassName} style={getSlimHeaderPillStyle()}>
                            ← Home
                        </Link>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <MathJaxContext config={mathjaxConfig}>
            <div className="report-print-root min-h-screen min-w-0 w-full flex flex-col">
                <SlimPageHeader
                    badgeLabel="★"
                    title="Important Questions"
                    subtitle="Review your marked questions and personal notes."
                    actions={
                        <>
                            <Link
                                href={studentHomeHref}
                                className={slimHeaderPillClassName}
                                style={getSlimHeaderPillStyle()}
                            >
                                ← Home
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
                            <ThemeIconToggle />
                            {allItems.length > 0 ? (
                                <button
                                    type="button"
                                    className={slimHeaderPillClassName}
                                    style={getSlimHeaderPillStyle("accent")}
                                    onClick={exportPdf}
                                    disabled={exporting}
                                >
                                    {exporting ? "Preparing…" : mobilePdfReady ? "Open PDF" : "Export PDF"}
                                </button>
                            ) : null}
                        </>
                    }
                />

                <main className="mx-auto box-border w-full min-w-0 max-w-5xl px-3 pt-5 pb-16 sm:px-4 sm:pt-8">
                    <section
                        className="w-full min-w-0 rounded-2xl border p-3 sm:p-6"
                        style={{ borderColor: "var(--border)", background: "var(--card)" }}
                    >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                                <h1 className="text-xl sm:text-2xl font-semibold">★ Important Questions</h1>
                                <p className="mt-1 text-xs opacity-70">
                                    Organize your saved questions subject-wise, chapter-wise, paper-wise, or by recent updates.
                                </p>
                            </div>
                            <div className="text-xs font-medium opacity-75">
                                {items === null ? "Loading…" : `${allItems.length} marked`}
                            </div>
                        </div>

                        {exportMsg ? <div className="report-export-status mt-2 text-xs opacity-70">{exportMsg}</div> : null}

                        {allItems.length > 0 ? (
                            <div className="report-summary-stats mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                                <div
                                    className="rounded-xl border p-3"
                                    style={{ borderColor: "rgba(245, 158, 11, 0.5)", background: "rgba(245, 158, 11, 0.12)" }}
                                >
                                    <div className="text-[11px] opacity-75">Total marked</div>
                                    <div className="text-xl font-semibold">{allItems.length}</div>
                                </div>
                                <div className="rounded-xl border p-3" style={{ borderColor: "var(--border)", background: "var(--muted)" }}>
                                    <div className="text-[11px] opacity-75">Subjects</div>
                                    <div className="text-xl font-semibold">{subjectCounts.length}</div>
                                </div>
                                <div className="rounded-xl border p-3" style={{ borderColor: "var(--border)", background: "var(--muted)" }}>
                                    <div className="text-[11px] opacity-75">Chapters</div>
                                    <div className="text-xl font-semibold">{totalChapters}</div>
                                </div>
                                <div className="rounded-xl border p-3" style={{ borderColor: "var(--border)", background: "var(--muted)" }}>
                                    <div className="text-[11px] opacity-75">Papers</div>
                                    <div className="text-xl font-semibold">{totalPapers}</div>
                                </div>
                            </div>
                        ) : null}
                    </section>

                    {actionError ? (
                        <div
                            className="report-print-controls mt-4 rounded-xl border px-3 py-2 text-xs text-red-400"
                            style={{ borderColor: "rgba(239, 68, 68, 0.45)", background: "rgba(239, 68, 68, 0.1)" }}
                            role="alert"
                        >
                            {actionError}
                        </div>
                    ) : null}

                    {items === null ? (
                        <div className="mt-8 rounded-2xl border p-8 text-center text-sm opacity-70" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                            Loading your important questions…
                        </div>
                    ) : allItems.length === 0 ? (
                        <div className="mt-6 rounded-2xl border p-6 text-center sm:p-10" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                            <div className="text-3xl" aria-hidden="true">☆</div>
                            <h2 className="mt-2 text-base font-semibold sm:text-lg">No important questions yet</h2>
                            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed opacity-75 sm:text-sm">
                                Open any submitted test report, tap <span className="font-semibold">★ Mark important</span> in the top bar, and save tricky questions with your own custom notes.
                            </p>
                            <div className="mt-5 flex flex-wrap justify-center gap-2">
                                <Link
                                    href={`${studentHomeHref}#history`}
                                    className={slimHeaderPillClassName}
                                    style={getSlimHeaderPillStyle("accent")}
                                >
                                    Open test history
                                </Link>
                                <Link
                                    href={studentHomeHref}
                                    className={slimHeaderPillClassName}
                                    style={getSlimHeaderPillStyle()}
                                >
                                    ← Back to Home
                                </Link>
                            </div>
                        </div>
                    ) : (
                        <>
                            <section
                                className="report-print-controls mt-5 flex flex-col gap-3 rounded-2xl border p-3 sm:p-4"
                                style={{ borderColor: "var(--border)", background: "var(--card)" }}
                                aria-label="Organize and filter important questions"
                            >
                                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Group questions by">
                                        <span className="mr-1 text-xs font-medium opacity-70">Group by:</span>
                                        {([
                                            { id: "subject", label: "Subject-wise" },
                                            { id: "chapter", label: "Chapter-wise" },
                                            { id: "paper", label: "Paper-wise" },
                                            { id: "recent", label: "Recent" },
                                        ] as const).map((option) => {
                                            const active = groupBy === option.id;
                                            return (
                                                <button
                                                    key={option.id}
                                                    type="button"
                                                    aria-pressed={active}
                                                    onClick={() => setGroupBy(option.id)}
                                                    className="inline-flex h-8 items-center justify-center rounded-full border px-3 text-xs font-medium whitespace-nowrap ui-click"
                                                    style={active
                                                        ? {
                                                            borderColor: "rgba(59,130,246,0.65)",
                                                            background: "linear-gradient(135deg, rgba(37,99,235,0.95), rgba(14,165,233,0.9))",
                                                            color: "#e0f2fe",
                                                        }
                                                        : {
                                                            borderColor: "var(--border)",
                                                            background: "var(--muted)",
                                                        }}
                                                >
                                                    {option.label}
                                                </button>
                                            );
                                        })}
                                    </div>
                                    <button
                                        type="button"
                                        aria-pressed={showAnswers}
                                        onClick={() => {
                                            setShowAnswers((prev) => !prev);
                                            setRevealedIds({});
                                        }}
                                        className="inline-flex h-8 items-center justify-center self-start rounded-full border px-3 text-xs font-medium whitespace-nowrap ui-click sm:self-auto"
                                        style={showAnswers
                                            ? { borderColor: "rgba(16,185,129,0.5)", background: "rgba(16,185,129,0.12)", color: "#34d399" }
                                            : { borderColor: "var(--border)", background: "var(--muted)" }}
                                    >
                                        {showAnswers ? "Answers shown" : "Answers hidden (self-test)"}
                                    </button>
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by subject">
                                    <button
                                        type="button"
                                        aria-pressed={subjectFilter === "all"}
                                        onClick={() => {
                                            setSubjectFilter("all");
                                            setChapterFilter("all");
                                        }}
                                        className="inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium whitespace-nowrap ui-click"
                                        style={subjectFilter === "all"
                                            ? { borderColor: "rgba(245,158,11,0.7)", background: "rgba(245,158,11,0.18)", color: "#fbbf24" }
                                            : { borderColor: "var(--border)", background: "var(--muted)" }}
                                    >
                                        All subjects
                                        <span className="rounded-full px-1.5 py-0.5 text-[10px]" style={{ background: "color-mix(in srgb, var(--foreground) 10%, transparent)" }}>
                                            {allItems.length}
                                        </span>
                                    </button>
                                    {subjectCounts.map((s) => {
                                        const active = subjectFilter === s.name;
                                        return (
                                            <button
                                                key={s.name}
                                                type="button"
                                                aria-pressed={active}
                                                onClick={() => {
                                                    setSubjectFilter(s.name);
                                                    setChapterFilter("all");
                                                }}
                                                className="inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium whitespace-nowrap ui-click"
                                                style={active
                                                    ? { borderColor: "rgba(245,158,11,0.7)", background: "rgba(245,158,11,0.18)", color: "#fbbf24" }
                                                    : { borderColor: "var(--border)", background: "var(--muted)" }}
                                            >
                                                {s.name}
                                                <span className="rounded-full px-1.5 py-0.5 text-[10px]" style={{ background: "color-mix(in srgb, var(--foreground) 10%, transparent)" }}>
                                                    {s.count}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>

                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                                    <select
                                        value={chapterFilter}
                                        onChange={(e) => setChapterFilter(e.target.value)}
                                        aria-label="Filter by chapter"
                                        className="h-9 w-full rounded-lg border px-2.5 text-xs ui-field"
                                        style={{ borderColor: "var(--border)", background: "var(--muted)", color: "var(--foreground)" }}
                                    >
                                        <option value="all">All chapters ({chapterOptions.length})</option>
                                        {chapterOptions.map((c) => (
                                            <option key={c.name} value={c.name}>
                                                {c.name} ({c.count})
                                            </option>
                                        ))}
                                    </select>

                                    <select
                                        value={paperFilter}
                                        onChange={(e) => {
                                            setPaperFilter(e.target.value);
                                            setChapterFilter("all");
                                        }}
                                        aria-label="Filter by paper"
                                        className="h-9 w-full rounded-lg border px-2.5 text-xs ui-field"
                                        style={{ borderColor: "var(--border)", background: "var(--muted)", color: "var(--foreground)" }}
                                    >
                                        <option value="all">All papers ({paperOptions.length})</option>
                                        {paperOptions.map((p) => (
                                            <option key={p.name} value={p.name}>
                                                {p.name} ({p.count})
                                            </option>
                                        ))}
                                    </select>

                                    <input
                                        type="search"
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        placeholder="Search question, note, chapter…"
                                        aria-label="Search important questions"
                                        className="h-9 w-full rounded-lg border px-3 text-xs ui-field"
                                        style={{ borderColor: "var(--border)", background: "var(--muted)", color: "var(--foreground)" }}
                                    />
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <span className="opacity-70" aria-live="polite">
                                        Showing {filteredItems.length} of {allItems.length}
                                    </span>
                                    {hasActiveFilters ? (
                                        <button
                                            type="button"
                                            onClick={resetFilters}
                                            className="inline-flex h-7 items-center rounded-full border px-2.5 text-[11px] ui-click"
                                            style={{ borderColor: "var(--border)", background: "transparent" }}
                                        >
                                            Reset filters
                                        </button>
                                    ) : null}
                                </div>
                            </section>

                            {filteredItems.length === 0 ? (
                                <div className="mt-6 rounded-2xl border p-6 text-center text-sm opacity-75" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                                    <div>No marked questions match your filters.</div>
                                    <button
                                        type="button"
                                        onClick={resetFilters}
                                        className={`${slimHeaderPillClassName} mt-3`}
                                        style={getSlimHeaderPillStyle("accent")}
                                    >
                                        Reset filters
                                    </button>
                                </div>
                            ) : (
                                <div className="mt-6 flex flex-col gap-6">
                                    {groups.map((group) => {
                                        const isCollapsed = Boolean(collapsedGroups[group.key]);
                                        return (
                                            <section key={group.key} className="min-w-0">
                                                <div className="report-section-heading flex items-center justify-between gap-3">
                                                    <div className="min-w-0">
                                                        <h2 className="text-base sm:text-lg font-semibold break-words">
                                                            {group.title}
                                                            <span
                                                                className="ml-2 inline-flex items-center rounded-full border px-2 py-0.5 align-middle text-[11px] font-medium"
                                                                style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                                            >
                                                                {group.items.length}
                                                            </span>
                                                        </h2>
                                                        {group.subtitle ? (
                                                            <div className="text-xs opacity-65">{group.subtitle}</div>
                                                        ) : null}
                                                    </div>
                                                    {groupBy !== "recent" ? (
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                setCollapsedGroups((prev) => ({
                                                                    ...prev,
                                                                    [group.key]: !prev[group.key],
                                                                }))
                                                            }
                                                            className="report-print-controls inline-flex h-7 shrink-0 items-center rounded-full border px-2.5 text-[11px] ui-click"
                                                            style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                                        >
                                                            {isCollapsed ? "Expand" : "Collapse"}
                                                        </button>
                                                    ) : null}
                                                </div>

                                                <div className={`report-questions-list mt-3 grid min-w-0 grid-cols-1 gap-4 ${isCollapsed ? "hidden print:block" : ""}`}>
                                                    {group.items.map((item) => {
                                                        const answerVisible = showAnswers || Boolean(revealedIds[item.questionId]);
                                                        const selectedOptionKeys = answerToOptionKeys(item.selectedAnswer);
                                                        const correctOptionKeys = answerToOptionKeys(item.correctAnswer);
                                                        const isEditing = editingNoteId === item.questionId;
                                                        const isBusy = savingId === item.questionId;

                                                        return (
                                                            <article
                                                                key={item.questionId}
                                                                className="report-question-card box-border w-full min-w-0 max-w-full overflow-hidden rounded-xl border p-3 shadow-sm sm:p-4"
                                                                style={{ borderColor: "rgba(245, 158, 11, 0.45)", background: "var(--card)" }}
                                                            >
                                                                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-xs">
                                                                    <div className="flex min-w-0 flex-wrap items-center gap-1.5 opacity-80">
                                                                        <span className="font-medium">{item.subject}</span>
                                                                        <span aria-hidden="true">·</span>
                                                                        <span className="break-words">{item.topicName}</span>
                                                                        <span aria-hidden="true">·</span>
                                                                        <span className="break-words">
                                                                            {item.paperTitle}
                                                                            {item.questionNumber ? ` (Q${item.questionNumber})` : ""}
                                                                        </span>
                                                                    </div>
                                                                    <div className="flex flex-wrap items-center gap-2">
                                                                        <span className="text-[11px] opacity-60">
                                                                            Saved {formatDateTimeIST(item.updatedAt)}
                                                                        </span>
                                                                        {item.attemptId ? (
                                                                            <Link
                                                                                href={`/attempt/${item.attemptId}/report`}
                                                                                className="report-print-controls inline-flex h-6 items-center rounded-full border px-2 text-[11px] ui-click"
                                                                                style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                                                            >
                                                                                Open report ↗
                                                                            </Link>
                                                                        ) : null}
                                                                    </div>
                                                                </div>

                                                                <div className="report-question-math mt-3 min-w-0 max-w-full text-base leading-relaxed">
                                                                    <QuestionContent
                                                                        text={item.questionText}
                                                                        imageUrls={item.imageUrls ?? []}
                                                                        imageSvg={item.imageSvg}
                                                                    />
                                                                </div>

                                                                {item.options?.length ? (
                                                                    <div className="report-options-grid mt-4 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
                                                                        {item.options.map((o) => {
                                                                            const selected = selectedOptionKeys.includes(o.key);
                                                                            const correct = correctOptionKeys.includes(o.key);
                                                                            const showCorrect = answerVisible && correct;
                                                                            const showSelectedWrong = answerVisible && selected && !correct;
                                                                            const optionImageUrls = o.imageUrl ? splitUrlList(o.imageUrl) : [];

                                                                            return (
                                                                                <div
                                                                                    key={o.key}
                                                                                    className={`report-option-card min-w-0 rounded border p-3${showCorrect ? " report-option-correct" : showSelectedWrong ? " report-option-selected" : ""}`}
                                                                                    style={{
                                                                                        borderColor: showCorrect
                                                                                            ? "rgba(16,185,129,0.5)"
                                                                                            : showSelectedWrong
                                                                                                ? "rgba(239,68,68,0.45)"
                                                                                                : "var(--border)",
                                                                                        background: showCorrect
                                                                                            ? "rgba(16,185,129,0.12)"
                                                                                            : showSelectedWrong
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

                                                                {answerVisible ? (
                                                                    <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
                                                                        {item.attempted !== null ? (
                                                                            <div>
                                                                                <span className="opacity-70">Your answer: </span>
                                                                                <span>{formatAnswer(item.selectedAnswer)}</span>
                                                                            </div>
                                                                        ) : null}
                                                                        <div>
                                                                            <span className="opacity-70">Correct answer: </span>
                                                                            <span className="font-medium text-emerald-400">
                                                                                {formatAnswer(item.correctAnswer)}
                                                                            </span>
                                                                        </div>
                                                                    </div>
                                                                ) : (
                                                                    <div className="report-print-controls mt-3">
                                                                        <button
                                                                            type="button"
                                                                            onClick={() =>
                                                                                setRevealedIds((prev) => ({
                                                                                    ...prev,
                                                                                    [item.questionId]: true,
                                                                                }))
                                                                            }
                                                                            className="inline-flex h-8 items-center rounded-full border px-3 text-xs font-medium ui-click"
                                                                            style={{
                                                                                borderColor: "rgba(16,185,129,0.5)",
                                                                                background: "rgba(16,185,129,0.1)",
                                                                            }}
                                                                        >
                                                                            Reveal answer
                                                                        </button>
                                                                    </div>
                                                                )}

                                                                <div
                                                                    className={`report-important-note mt-3 rounded-xl border p-3 ${!item.note && !isEditing ? "report-print-controls" : ""}`}
                                                                    style={{
                                                                        borderColor: "rgba(245, 158, 11, 0.45)",
                                                                        background: "rgba(245, 158, 11, 0.08)",
                                                                    }}
                                                                >
                                                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                                                        <div className="text-xs font-semibold text-amber-400">★ Your note</div>
                                                                        <div className="report-print-controls flex items-center gap-1.5">
                                                                            {!isEditing ? (
                                                                                <button
                                                                                    type="button"
                                                                                    disabled={isBusy}
                                                                                    onClick={() => {
                                                                                        setEditingNoteId(item.questionId);
                                                                                        setDraftNote(item.note ?? "");
                                                                                        setActionError(null);
                                                                                    }}
                                                                                    className="inline-flex h-7 items-center rounded-full border px-2.5 text-[11px] ui-click"
                                                                                    style={{ borderColor: "rgba(245, 158, 11, 0.45)", background: "var(--card)" }}
                                                                                >
                                                                                    {item.note ? "Edit note" : "Add note"}
                                                                                </button>
                                                                            ) : null}
                                                                            <button
                                                                                type="button"
                                                                                disabled={isBusy}
                                                                                onClick={() => void removeMark(item)}
                                                                                className="inline-flex h-7 items-center rounded-full border px-2.5 text-[11px] text-red-400 ui-click"
                                                                                style={{ borderColor: "rgba(239, 68, 68, 0.35)", background: "transparent" }}
                                                                            >
                                                                                Remove
                                                                            </button>
                                                                        </div>
                                                                    </div>

                                                                    {isEditing ? (
                                                                        <div className="report-print-controls mt-2">
                                                                            <textarea
                                                                                rows={3}
                                                                                maxLength={4000}
                                                                                autoFocus
                                                                                value={draftNote}
                                                                                disabled={isBusy}
                                                                                onChange={(e) => setDraftNote(e.target.value)}
                                                                                onKeyDown={(e) => {
                                                                                    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                                                                                        e.preventDefault();
                                                                                        void saveNote(item);
                                                                                    }
                                                                                }}
                                                                                placeholder="Write your custom note (formula, mistake, trick, shortcut…)"
                                                                                className="w-full resize-y rounded-lg border px-3 py-2 text-xs leading-relaxed ui-field sm:text-sm"
                                                                                style={{ borderColor: "var(--border)", background: "var(--card)", color: "var(--foreground)" }}
                                                                            />
                                                                            <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
                                                                                <button
                                                                                    type="button"
                                                                                    disabled={isBusy}
                                                                                    onClick={() => {
                                                                                        setEditingNoteId(null);
                                                                                        setDraftNote("");
                                                                                    }}
                                                                                    className="inline-flex h-8 items-center rounded-full border px-3 text-xs ui-click"
                                                                                    style={{ borderColor: "var(--border)", background: "transparent" }}
                                                                                >
                                                                                    Cancel
                                                                                </button>
                                                                                <button
                                                                                    type="button"
                                                                                    disabled={isBusy}
                                                                                    onClick={() => void saveNote(item)}
                                                                                    className="inline-flex h-8 items-center rounded-full border px-3 text-xs font-semibold ui-click"
                                                                                    style={{
                                                                                        borderColor: "rgba(59, 130, 246, 0.55)",
                                                                                        background: "linear-gradient(135deg, rgba(37,99,235,0.95), rgba(14,165,233,0.9))",
                                                                                        color: "#e0f2fe",
                                                                                    }}
                                                                                >
                                                                                    {isBusy ? "Saving…" : "Save note"}
                                                                                </button>
                                                                            </div>
                                                                        </div>
                                                                    ) : item.note ? (
                                                                        <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed">
                                                                            {item.note}
                                                                        </p>
                                                                    ) : (
                                                                        <p className="mt-1 text-xs opacity-60">No note added yet.</p>
                                                                    )}
                                                                </div>
                                                            </article>
                                                        );
                                                    })}
                                                </div>
                                            </section>
                                        );
                                    })}
                                </div>
                            )}
                        </>
                    )}
                </main>

                {removedUndo ? (
                    <div
                        className="report-print-controls fixed inset-x-3 bottom-4 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl border p-3 shadow-2xl backdrop-blur-md"
                        style={{
                            borderColor: "var(--border)",
                            background: "color-mix(in srgb, var(--card) 95%, transparent)",
                            bottom: "calc(1rem + env(safe-area-inset-bottom))",
                        }}
                        role="status"
                    >
                        <div className="min-w-0 truncate text-xs">
                            Removed from Important Questions.
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                            <button
                                type="button"
                                onClick={() => void undoRemove()}
                                className={slimHeaderPillClassName}
                                style={getSlimHeaderPillStyle("accent")}
                            >
                                Undo
                            </button>
                            <button
                                type="button"
                                onClick={() => setRemovedUndo(null)}
                                aria-label="Dismiss notification"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-full border text-xs ui-click"
                                style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                            >
                                ×
                            </button>
                        </div>
                    </div>
                ) : null}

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
