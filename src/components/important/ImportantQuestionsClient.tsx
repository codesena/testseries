"use client";

import Link from "next/link";
import { MathJaxContext } from "better-react-mathjax";
import { useEffect, useMemo, useRef, useState } from "react";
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
import { AdminNavigation } from "@/components/admin/AdminNavigation";
import {
    Badge,
    FilterChip,
    NoteTextarea,
    SearchField,
    SectionHeader,
    SegmentedControl,
    SelectField,
    StatTile,
    SurfaceCard,
    UiButton,
    UiLinkButton,
} from "@/components/ui";
import { formatDateTimeIST } from "@/lib/time";
import { applyLightSvgsForPrint, areReportAssetsReady, preloadReportAssets, prepareReportForPrint } from "@/lib/report-print";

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
    studentId: string;
    studentName: string;
    studentUsername: string;
    questionId: string;
    attemptId: string | null;
    attemptStartedAt: string | null;
    attemptEndedAt: string | null;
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
    paletteStatus: string | null;
    attempted: boolean | null;
    correct: boolean | null;
    marks: number | null;
    timeSpentSeconds: number | null;
};

type StudentFilterOption = {
    id: string;
    name: string;
    username: string;
    count: number;
};

type GroupByMode = "subject" | "chapter" | "paper" | "student" | "recent";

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

function fmtCompact(s: number) {
    const mm = Math.floor(s / 60);
    const ss = s % 60;
    return mm > 0 ? `${mm}m ${ss}s` : `${ss}s`;
}

function formatPaletteStatus(status: string | null): string {
    switch (status) {
        case "ANSWERED_SAVED":
            return "Answered & Saved";
        case "MARKED_FOR_REVIEW":
            return "Marked for Review";
        case "ANSWERED_MARKED_FOR_REVIEW":
            return "Answered & Marked for Review";
        case "VISITED_NOT_ANSWERED":
            return "Visited, Not Answered";
        case "NOT_VISITED":
            return "Not Visited";
        default:
            return status ?? "—";
    }
}

export function ImportantQuestionsClient({
    isAdmin = false,
    adminMode = false,
    initialStudentId = "all",
}: {
    isAdmin?: boolean;
    adminMode?: boolean;
    initialStudentId?: string;
}) {
    const studentHomeHref = isAdmin ? "/?view=student" : "/";
    const [items, setItems] = useState<ImportantQuestionItem[] | null>(null);
    const [students, setStudents] = useState<StudentFilterOption[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [groupBy, setGroupBy] = useState<GroupByMode>("subject");
    const [studentFilter, setStudentFilter] = useState<string>(initialStudentId || "all");
    const [subjectFilter, setSubjectFilter] = useState<string>("all");
    const [chapterFilter, setChapterFilter] = useState<string>("all");
    const [paperFilter, setPaperFilter] = useState<string>("all");
    const [searchQuery, setSearchQuery] = useState<string>("");
    const [showMobileFilters, setShowMobileFilters] = useState<boolean>(false);
    const [showAnswers, setShowAnswers] = useState<boolean>(true);
    const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
    const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

    // Inline note editing state (keyed by `${studentId}::${questionId}`)
    const [editingNoteKey, setEditingNoteKey] = useState<string | null>(null);
    const [draftNote, setDraftNote] = useState<string>("");
    const [savingKey, setSavingKey] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [removedUndo, setRemovedUndo] = useState<ImportantQuestionItem | null>(null);

    // Print / PDF export state
    const [exporting, setExporting] = useState(false);
    const [mobilePdfReady, setMobilePdfReady] = useState(false);
    const [exportMsg, setExportMsg] = useState<string | null>(null);
    const exportMsgTimerRef = useRef<number | null>(null);

    const flashExportMsg = (msg: string | null) => {
        if (exportMsgTimerRef.current != null) {
            window.clearTimeout(exportMsgTimerRef.current);
            exportMsgTimerRef.current = null;
        }
        setExportMsg(msg);
        if (msg) {
            exportMsgTimerRef.current = window.setTimeout(() => {
                setExportMsg(null);
                exportMsgTimerRef.current = null;
            }, 5000);
        }
    };

    useEffect(() => {
        return () => {
            if (exportMsgTimerRef.current != null) {
                window.clearTimeout(exportMsgTimerRef.current);
            }
        };
    }, []);

    useEffect(() => {
        if (!adminMode) return;
        setStudentFilter(initialStudentId || "all");
    }, [adminMode, initialStudentId]);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const res = await apiGet<{
                    items: ImportantQuestionItem[];
                    students?: StudentFilterOption[];
                }>(`/api/important-questions${adminMode ? "?adminMode=true" : ""}`);
                if (!cancelled) {
                    setItems(res.items);
                    if (res.students) setStudents(res.students);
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
    }, [adminMode]);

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
            flashExportMsg("Print dialog opened. Choose Save as PDF.");
        };
        const onAfterPrint = () => {
            setMobilePdfReady(false);
            flashExportMsg(null);
        };
        window.addEventListener("beforeprint", onBeforePrint);
        window.addEventListener("afterprint", onAfterPrint);
        return () => {
            window.removeEventListener("beforeprint", onBeforePrint);
            window.removeEventListener("afterprint", onAfterPrint);
        };
    }, []);

    const allItems = useMemo(() => items ?? [], [items]);

    const studentOptions = useMemo(() => {
        if (!adminMode) return [];
        const liveCounts = new Map<string, number>();
        const meta = new Map<string, { id: string; name: string; username: string }>();
        for (const s of students) {
            meta.set(s.id, { id: s.id, name: s.name, username: s.username });
        }
        for (const item of allItems) {
            liveCounts.set(item.studentId, (liveCounts.get(item.studentId) ?? 0) + 1);
            if (!meta.has(item.studentId)) {
                meta.set(item.studentId, {
                    id: item.studentId,
                    name: item.studentName,
                    username: item.studentUsername,
                });
            }
        }
        return Array.from(meta.values())
            .map((u) => ({ ...u, count: liveCounts.get(u.id) ?? 0 }))
            .sort((a, b) => {
                if (b.count !== a.count) return b.count - a.count;
                return a.name.localeCompare(b.name);
            });
    }, [adminMode, students, allItems]);

    const selectedStudentMeta = useMemo(
        () => (adminMode && studentFilter !== "all" ? studentOptions.find((s) => s.id === studentFilter) ?? null : null),
        [adminMode, studentFilter, studentOptions],
    );

    const studentScopedItems = useMemo(() => {
        if (!adminMode || studentFilter === "all") return allItems;
        return allItems.filter((item) => item.studentId === studentFilter);
    }, [adminMode, studentFilter, allItems]);

    const subjectCounts = useMemo(() => {
        const map = new Map<string, number>();
        for (const item of studentScopedItems) {
            map.set(item.subject, (map.get(item.subject) ?? 0) + 1);
        }
        return Array.from(map.entries())
            .sort(([a], [b]) => compareSubjects(a, b))
            .map(([name, count]) => ({ name, count }));
    }, [studentScopedItems]);

    const chapterOptions = useMemo(() => {
        const scoped = studentScopedItems.filter((item) => (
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
    }, [studentScopedItems, subjectFilter, paperFilter]);

    const paperOptions = useMemo(() => {
        const map = new Map<string, number>();
        for (const item of studentScopedItems) {
            map.set(item.paperTitle, (map.get(item.paperTitle) ?? 0) + 1);
        }
        return Array.from(map.entries())
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([name, count]) => ({ name, count }));
    }, [studentScopedItems]);

    const totalChapters = useMemo(
        () => new Set(studentScopedItems.map((i) => `${i.subject}::${i.topicName}`)).size,
        [studentScopedItems],
    );

    const totalPapers = useMemo(
        () => new Set(studentScopedItems.map((i) => i.paperTitle)).size,
        [studentScopedItems],
    );

    const filteredItems = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return studentScopedItems.filter((item) => {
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
                    adminMode ? item.studentName : "",
                    adminMode ? item.studentUsername : "",
                ]
                    .join(" ")
                    .toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [studentScopedItems, subjectFilter, chapterFilter, paperFilter, searchQuery, adminMode]);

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
                    : groupBy === "student"
                        ? `${item.studentName} (@${item.studentUsername})`
                        : item.paperTitle;
            const list = bucket.get(key) ?? [];
            list.push(item);
            bucket.set(key, list);
        }

        const entries = Array.from(bucket.entries());
        if (groupBy === "subject") {
            entries.sort(([a], [b]) => compareSubjects(a, b));
        } else if (groupBy === "chapter" || groupBy === "student") {
            entries.sort(([a, listA], [b, listB]) => {
                if (listB.length !== listA.length) return listB.length - listA.length;
                return a.localeCompare(b);
            });
        } else {
            entries.sort(([a], [b]) => a.localeCompare(b));
        }

        return entries.map(([key, list]) => {
            const subtitle = groupBy === "chapter" || groupBy === "student"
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

    const advancedFilterCount = (chapterFilter !== "all" ? 1 : 0) + (paperFilter !== "all" ? 1 : 0);
    const hasActiveFilters =
        (adminMode && studentFilter !== "all") ||
        subjectFilter !== "all" ||
        chapterFilter !== "all" ||
        paperFilter !== "all" ||
        searchQuery.trim() !== "";

    const groupOptions = useMemo(
        () => [
            { id: "subject" as const, label: "Subject" },
            { id: "chapter" as const, label: "Chapter" },
            { id: "paper" as const, label: "Paper" },
            ...(adminMode ? [{ id: "student" as const, label: "Student" }] : []),
            { id: "recent" as const, label: "Recent" },
        ],
        [adminMode],
    );

    function resetFilters() {
        setStudentFilter("all");
        setSubjectFilter("all");
        setChapterFilter("all");
        setPaperFilter("all");
        setSearchQuery("");
    }

    function triggerPrintNow() {
        setMobilePdfReady(false);
        flashExportMsg("Opening print dialog… Choose Save as PDF.");
        applyLightSvgsForPrint();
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
        flashExportMsg("Preparing PDF: loading images and math…");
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
                        flashExportMsg("PDF is ready. Tap Open PDF below to show your phone's Save as PDF dialog.");
                    }
                }, 400);
                flashExportMsg("Print dialog opened. Choose Save as PDF.");
                return;
            }
            setMobilePdfReady(true);
            flashExportMsg("PDF is ready. Tap Open PDF to show your phone's Save as PDF dialog.");
        } catch {
            setMobilePdfReady(true);
            flashExportMsg("Tap Open PDF to open print options and Save as PDF.");
        } finally {
            setExporting(false);
        }
    }

    async function saveNote(item: ImportantQuestionItem) {
        const key = `${item.studentId}::${item.questionId}`;
        if (savingKey) return;
        setSavingKey(key);
        setActionError(null);
        try {
            const res = await apiPost<{
                ok: boolean;
                mark: { note: string | null; updatedAt: string };
            }>("/api/important-questions", {
                questionId: item.questionId,
                attemptId: item.attemptId,
                ...(adminMode ? { studentId: item.studentId } : {}),
                note: draftNote,
            });
            setItems((prev) =>
                (prev ?? []).map((row) =>
                    row.questionId === item.questionId && row.studentId === item.studentId
                        ? { ...row, note: res.mark.note, updatedAt: res.mark.updatedAt }
                        : row,
                ),
            );
            setEditingNoteKey(null);
            setDraftNote("");
        } catch (e) {
            setActionError(e instanceof Error ? e.message : "Could not save note.");
        } finally {
            setSavingKey(null);
        }
    }

    async function removeMark(item: ImportantQuestionItem) {
        const key = `${item.studentId}::${item.questionId}`;
        if (savingKey) return;
        setSavingKey(key);
        setActionError(null);
        try {
            const studentParam = adminMode ? `&studentId=${encodeURIComponent(item.studentId)}` : "";
            const res = await fetch(`/api/important-questions?questionId=${encodeURIComponent(item.questionId)}${studentParam}`, {
                method: "DELETE",
            });
            if (!res.ok) {
                const text = await res.text().catch(() => "");
                throw new Error(text || `Failed to remove question (${res.status})`);
            }
            setItems((prev) =>
                (prev ?? []).filter((row) => !(row.questionId === item.questionId && row.studentId === item.studentId)),
            );
            setRemovedUndo(item);
            if (editingNoteKey === key) {
                setEditingNoteKey(null);
                setDraftNote("");
            }
        } catch (e) {
            setActionError(e instanceof Error ? e.message : "Could not remove question.");
        } finally {
            setSavingKey(null);
        }
    }

    async function undoRemove() {
        if (!removedUndo || savingKey) return;
        const restore = removedUndo;
        const key = `${restore.studentId}::${restore.questionId}`;
        setSavingKey(key);
        setActionError(null);
        try {
            const res = await apiPost<{
                ok: boolean;
                mark: { note: string | null; updatedAt: string };
            }>("/api/important-questions", {
                questionId: restore.questionId,
                attemptId: restore.attemptId,
                ...(adminMode ? { studentId: restore.studentId } : {}),
                note: restore.note,
            });
            setItems((prev) => [
                { ...restore, note: res.mark.note, updatedAt: res.mark.updatedAt },
                ...(prev ?? []).filter((row) => !(row.questionId === restore.questionId && row.studentId === restore.studentId)),
            ]);
            setRemovedUndo(null);
        } catch (e) {
            setActionError(e instanceof Error ? e.message : "Could not restore question.");
        } finally {
            setSavingKey(null);
        }
    }

    if (error) {
        return (
            <div className="min-h-screen flex items-center justify-center px-4">
                <SurfaceCard padding="lg" className="max-w-md w-full text-center">
                    <div className="text-base font-semibold">Could not load Important Questions</div>
                    <div className="mt-1 text-sm text-tone-danger">{error}</div>
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                        <UiButton variant="primary" size="md" onClick={() => window.location.reload()}>
                            Retry
                        </UiButton>
                        <UiLinkButton href={studentHomeHref} variant="secondary" size="md">
                            ← Home
                        </UiLinkButton>
                    </div>
                </SurfaceCard>
            </div>
        );
    }

    return (
        <MathJaxContext config={mathjaxConfig}>
            <div className="report-print-root min-h-screen min-w-0 w-full flex flex-col">
                {adminMode ? (
                    <AdminNavigation active="important" />
                ) : (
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
                                        href="/admin/important"
                                        className={slimHeaderPillClassName}
                                        style={getSlimHeaderPillStyle("ghost")}
                                    >
                                        All students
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
                )}

                <main className="mx-auto box-border w-full min-w-0 max-w-5xl px-3 pt-4 pb-16 sm:px-4 sm:pt-7">
                    <SurfaceCard as="section" padding="sm" className="w-full sm:p-5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                                <h1 className="text-lg font-semibold leading-tight sm:text-2xl">
                                    ★ {adminMode ? "Student Important Questions" : "Important Questions"}
                                </h1>
                                <p className="mt-0.5 text-xs leading-snug opacity-70">
                                    {adminMode
                                        ? selectedStudentMeta
                                            ? `${selectedStudentMeta.name} (@${selectedStudentMeta.username})`
                                            : "All students — filter by student, subject, chapter, or paper."
                                        : "Saved questions organized by subject, chapter, paper, or recency."}
                                </p>
                            </div>
                            {adminMode && studentScopedItems.length > 0 ? (
                                <UiButton
                                    variant="primary"
                                    size="sm"
                                    className="report-print-controls"
                                    onClick={exportPdf}
                                    disabled={exporting}
                                >
                                    {exporting ? "Preparing…" : mobilePdfReady ? "Open PDF" : "Export PDF"}
                                </UiButton>
                            ) : null}
                        </div>

                        {exportMsg ? (
                            <div className="report-export-status mt-2 text-[11px] opacity-75">
                                {exportMsg}
                            </div>
                        ) : null}

                        {allItems.length > 0 ? (
                            <div className="report-summary-stats mt-3 grid grid-cols-4 gap-1.5 sm:mt-4 sm:gap-3">
                                <StatTile label="Marked" value={studentScopedItems.length} tone="warning" compact />
                                <StatTile label="Subjects" value={subjectCounts.length} compact />
                                <StatTile label="Chapters" value={totalChapters} compact />
                                <StatTile label="Papers" value={totalPapers} compact />
                            </div>
                        ) : null}
                    </SurfaceCard>

                    {actionError ? (
                        <SurfaceCard
                            padding="sm"
                            className="report-print-controls mt-3 text-xs text-tone-danger"
                            style={{ borderColor: "var(--danger-border)", background: "var(--danger-bg)" }}
                        >
                            {actionError}
                        </SurfaceCard>
                    ) : null}

                    {items === null ? (
                        <SurfaceCard padding="lg" className="mt-5 text-center text-sm opacity-70">
                            Loading your important questions…
                        </SurfaceCard>
                    ) : allItems.length === 0 ? (
                        <SurfaceCard padding="lg" className="mt-5 text-center sm:p-10">
                            <div className="text-3xl" aria-hidden="true">☆</div>
                            <h2 className="mt-2 text-base font-semibold sm:text-lg">No important questions yet</h2>
                            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed opacity-75 sm:text-sm">
                                Open any submitted test report, tap <span className="font-semibold">★ Mark important</span> in the top bar, and save tricky questions with your own custom notes.
                            </p>
                            <div className="mt-5 flex flex-wrap justify-center gap-2">
                                <UiLinkButton href={`${studentHomeHref}#history`} variant="primary" size="md">
                                    Open test history
                                </UiLinkButton>
                                <UiLinkButton href={studentHomeHref} variant="secondary" size="md">
                                    ← Back to Home
                                </UiLinkButton>
                            </div>
                        </SurfaceCard>
                    ) : (
                        <>
                            <SurfaceCard
                                as="section"
                                padding="sm"
                                className="report-print-controls mt-3.5 flex flex-col gap-2.5 sm:mt-4"
                            >
                                {/* Row 1: Group by segmented bar (never wraps awkwardly) */}
                                <div className="flex min-w-0 items-center justify-between gap-2">
                                    <SegmentedControl
                                        ariaLabel="Group questions by"
                                        value={groupBy}
                                        onChange={setGroupBy}
                                        options={groupOptions}
                                    />
                                    <UiButton
                                        variant={showAnswers ? "secondary" : "warning"}
                                        active={!showAnswers}
                                        size="sm"
                                        className="hidden sm:inline-flex"
                                        aria-pressed={showAnswers}
                                        onClick={() => {
                                            setShowAnswers((prev) => !prev);
                                            setRevealedIds({});
                                        }}
                                    >
                                        {showAnswers ? "Answers: On" : "Self-test"}
                                    </UiButton>
                                </div>

                                {/* Row 2 (admin only): Student select + 1-row quick pills */}
                                {adminMode ? (
                                    <div className="flex min-w-0 flex-col gap-2 rounded-xl border p-2" style={{ borderColor: "var(--border)", background: "var(--background)" }}>
                                        <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[auto_minmax(0,18rem)] sm:items-center sm:justify-between">
                                            <label htmlFor="admin-important-student-filter" className="text-xs font-medium opacity-75">
                                                Student
                                            </label>
                                            <SelectField
                                                id="admin-important-student-filter"
                                                value={studentFilter}
                                                onChange={(e) => {
                                                    setStudentFilter(e.target.value);
                                                    setSubjectFilter("all");
                                                    setChapterFilter("all");
                                                    setPaperFilter("all");
                                                }}
                                            >
                                                <option value="all">All students ({allItems.length})</option>
                                                {studentOptions.map((s) => (
                                                    <option key={s.id} value={s.id}>
                                                        {s.name} (@{s.username}) — {s.count}
                                                    </option>
                                                ))}
                                            </SelectField>
                                        </div>
                                        {studentOptions.some((s) => s.count > 0) ? (
                                            <div className="flex min-w-0 max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap" role="group" aria-label="Quick select student">
                                                <FilterChip
                                                    label="All students"
                                                    count={allItems.length}
                                                    active={studentFilter === "all"}
                                                    onClick={() => {
                                                        setStudentFilter("all");
                                                        setSubjectFilter("all");
                                                        setChapterFilter("all");
                                                        setPaperFilter("all");
                                                    }}
                                                />
                                                {studentOptions.filter((s) => s.count > 0).map((s) => (
                                                    <FilterChip
                                                        key={s.id}
                                                        label={s.name}
                                                        count={s.count}
                                                        active={studentFilter === s.id}
                                                        onClick={() => {
                                                            setStudentFilter(s.id);
                                                            setSubjectFilter("all");
                                                            setChapterFilter("all");
                                                            setPaperFilter("all");
                                                        }}
                                                    />
                                                ))}
                                            </div>
                                        ) : null}
                                    </div>
                                ) : null}

                                {/* Row 3: Subject chips — single horizontal row on mobile */}
                                <div
                                    className="flex min-w-0 max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap"
                                    role="group"
                                    aria-label="Filter by subject"
                                >
                                    <FilterChip
                                        label="All"
                                        count={studentScopedItems.length}
                                        active={subjectFilter === "all"}
                                        tone="warning"
                                        onClick={() => {
                                            setSubjectFilter("all");
                                            setChapterFilter("all");
                                        }}
                                    />
                                    {subjectCounts.map((s) => (
                                        <FilterChip
                                            key={s.name}
                                            label={s.name}
                                            count={s.count}
                                            active={subjectFilter === s.name}
                                            tone="warning"
                                            onClick={() => {
                                                setSubjectFilter(s.name);
                                                setChapterFilter("all");
                                            }}
                                        />
                                    ))}
                                </div>

                                {/* Row 4: Search + Mobile Filters toggle + Answers toggle */}
                                <div className="flex min-w-0 items-center gap-1.5">
                                    <SearchField
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        placeholder="Search question, note, chapter…"
                                        aria-label="Search important questions"
                                    />
                                    <UiButton
                                        variant="secondary"
                                        size="sm"
                                        active={showMobileFilters || advancedFilterCount > 0}
                                        className="sm:hidden"
                                        aria-expanded={showMobileFilters}
                                        onClick={() => setShowMobileFilters((prev) => !prev)}
                                    >
                                        Filters{advancedFilterCount > 0 ? ` (${advancedFilterCount})` : ""}
                                    </UiButton>
                                    <UiButton
                                        variant={showAnswers ? "secondary" : "warning"}
                                        active={!showAnswers}
                                        size="sm"
                                        className="sm:hidden"
                                        aria-pressed={showAnswers}
                                        onClick={() => {
                                            setShowAnswers((prev) => !prev);
                                            setRevealedIds({});
                                        }}
                                    >
                                        {showAnswers ? "Ans: On" : "Test"}
                                    </UiButton>
                                </div>

                                {/* Row 5: Chapter & Paper selects (always visible on sm+, expandable on mobile) */}
                                <div className={`${showMobileFilters || advancedFilterCount > 0 ? "grid" : "hidden"} grid-cols-1 gap-2 sm:grid sm:grid-cols-2`}>
                                    <SelectField
                                        value={chapterFilter}
                                        onChange={(e) => setChapterFilter(e.target.value)}
                                        aria-label="Filter by chapter"
                                    >
                                        <option value="all">All chapters ({chapterOptions.length})</option>
                                        {chapterOptions.map((c) => (
                                            <option key={c.name} value={c.name}>
                                                {c.name} ({c.count})
                                            </option>
                                        ))}
                                    </SelectField>

                                    <SelectField
                                        value={paperFilter}
                                        onChange={(e) => {
                                            setPaperFilter(e.target.value);
                                            setChapterFilter("all");
                                        }}
                                        aria-label="Filter by paper"
                                    >
                                        <option value="all">All papers ({paperOptions.length})</option>
                                        {paperOptions.map((p) => (
                                            <option key={p.name} value={p.name}>
                                                {p.name} ({p.count})
                                            </option>
                                        ))}
                                    </SelectField>
                                </div>

                                {/* Footer row */}
                                <div className="flex items-center justify-between gap-2 text-[11px] opacity-75">
                                    <span aria-live="polite">
                                        Showing {filteredItems.length} of {studentScopedItems.length}
                                        {adminMode && studentFilter !== "all" ? ` (${allItems.length} total)` : ""}
                                    </span>
                                    {hasActiveFilters ? (
                                        <UiButton variant="ghost" size="xs" onClick={resetFilters}>
                                            Reset
                                        </UiButton>
                                    ) : null}
                                </div>
                            </SurfaceCard>

                            {filteredItems.length === 0 ? (
                                <SurfaceCard padding="lg" className="mt-5 text-center text-sm opacity-80">
                                    <div>No marked questions match your filters.</div>
                                    <UiButton variant="primary" size="sm" className="mt-3" onClick={resetFilters}>
                                        Reset filters
                                    </UiButton>
                                </SurfaceCard>
                            ) : (
                                <div className="mt-5 flex flex-col gap-5 sm:mt-6 sm:gap-6">
                                    {groups.map((group) => {
                                        const isCollapsed = Boolean(collapsedGroups[group.key]);
                                        return (
                                            <section key={group.key} className="min-w-0">
                                                <SectionHeader
                                                    className="report-section-heading"
                                                    title={group.title}
                                                    count={group.items.length}
                                                    subtitle={group.subtitle}
                                                    action={groupBy !== "recent" ? (
                                                        <UiButton
                                                            variant="ghost"
                                                            size="xs"
                                                            className="report-print-controls"
                                                            onClick={() =>
                                                                setCollapsedGroups((prev) => ({
                                                                    ...prev,
                                                                    [group.key]: !prev[group.key],
                                                                }))
                                                            }
                                                        >
                                                            {isCollapsed ? "Expand" : "Collapse"}
                                                        </UiButton>
                                                    ) : null}
                                                />

                                                <div className={`report-questions-list mt-3 grid min-w-0 grid-cols-1 gap-3.5 sm:gap-4 ${isCollapsed ? "hidden print:block" : ""}`}>
                                                    {group.items.map((item) => {
                                                        const itemKey = `${item.studentId}::${item.questionId}`;
                                                        const answerVisible = showAnswers || Boolean(revealedIds[itemKey]);
                                                        const selectedOptionKeys = answerToOptionKeys(item.selectedAnswer);
                                                        const correctOptionKeys = answerToOptionKeys(item.correctAnswer);
                                                        const isEditing = editingNoteKey === itemKey;
                                                        const isBusy = savingKey === itemKey;
                                                        const hasAttemptDetails = item.attempted !== null;
                                                        const resultLabel = !item.attempted ? "Unattempted" : item.correct ? "Correct" : "Incorrect";
                                                        const resultClass = !item.attempted
                                                            ? "opacity-70"
                                                            : item.correct
                                                                ? "text-green-600"
                                                                : "text-red-600";
                                                        const resultTone = !item.attempted
                                                            ? "neutral"
                                                            : item.correct
                                                                ? "success"
                                                                : "danger";
                                                        const timeSeconds = item.timeSpentSeconds ?? 0;
                                                        const timeClass = timeSeconds > 240
                                                            ? "text-tone-danger font-medium"
                                                            : timeSeconds > 180
                                                                ? "text-tone-warning font-medium"
                                                                : "opacity-70";
                                                        const marksValue = item.marks ?? 0;
                                                        const marksClass = marksValue > 0
                                                            ? "text-tone-success font-medium"
                                                            : marksValue < 0
                                                                ? "text-tone-danger font-medium"
                                                                : "opacity-70";
                                                        const formattedMarks = marksValue > 0
                                                            ? `+${marksValue.toFixed(2)}`
                                                            : marksValue.toFixed(2);
                                                        const reportHref = item.attemptId
                                                            ? (adminMode && item.testId
                                                                ? `/admin/candidate/${item.studentId}/test/${item.testId}/attempt/${item.attemptId}/report`
                                                                : `/attempt/${item.attemptId}/report`)
                                                            : null;

                                                        return (
                                                            <SurfaceCard
                                                                key={itemKey}
                                                                as="article"
                                                                padding="sm"
                                                                className="report-question-card box-border w-full max-w-full overflow-hidden shadow-sm sm:p-4"
                                                                style={{ borderColor: "rgba(245, 158, 11, 0.45)" }}
                                                            >
                                                                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-xs">
                                                                    <div className="flex min-w-0 flex-wrap items-center gap-1.5 opacity-80">
                                                                        {adminMode ? (
                                                                            <Badge tone="accent" size="sm">
                                                                                {item.studentName} (@{item.studentUsername})
                                                                            </Badge>
                                                                        ) : null}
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
                                                                        {hasAttemptDetails && answerVisible ? (
                                                                            <>
                                                                                <span className={`font-medium ${resultClass}`}>{resultLabel}</span>
                                                                                <span className={timeClass}>Time: {fmtCompact(timeSeconds)}</span>
                                                                                <span>
                                                                                    <span className="opacity-70">Marks: </span>
                                                                                    <span className={marksClass}>{formattedMarks}</span>
                                                                                </span>
                                                                            </>
                                                                        ) : null}
                                                                        <span className="text-[11px] opacity-60">
                                                                            Saved {formatDateTimeIST(item.updatedAt)}
                                                                        </span>
                                                                        {reportHref ? (
                                                                            <UiLinkButton
                                                                                href={reportHref}
                                                                                variant="secondary"
                                                                                size="xs"
                                                                                className="report-print-controls"
                                                                            >
                                                                                Open report ↗
                                                                            </UiLinkButton>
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
                                                                                    className={`report-option-card min-w-0 rounded-lg border p-3${showCorrect ? " report-option-correct" : showSelectedWrong ? " report-option-selected" : ""}`}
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
                                                                                            {answerVisible && (selected || correct) ? (
                                                                                                <div className="mt-1.5 flex flex-wrap gap-1.5">
                                                                                                    {selected ? (
                                                                                                        <Badge tone={correct ? "success" : "danger"}>
                                                                                                            {adminMode ? `Marked by ${item.studentName}` : "Your pick"}
                                                                                                        </Badge>
                                                                                                    ) : null}
                                                                                                    {correct && !selected ? (
                                                                                                        <Badge tone="success">Correct answer</Badge>
                                                                                                    ) : null}
                                                                                                </div>
                                                                                            ) : null}
                                                                                        </div>
                                                                                    </div>
                                                                                </div>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                ) : null}

                                                                {answerVisible ? (
                                                                    <div
                                                                        className="mt-3 rounded-xl border p-3 text-xs sm:text-sm"
                                                                        style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                                                    >
                                                                        <div className="grid grid-cols-1 gap-x-5 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-3">
                                                                            {hasAttemptDetails ? (
                                                                                <div className="flex flex-wrap items-center gap-1.5">
                                                                                    <span className="opacity-70">
                                                                                        {adminMode ? `${item.studentName} marked:` : "Your answer:"}
                                                                                    </span>
                                                                                    <span className="font-semibold">{formatAnswer(item.selectedAnswer)}</span>
                                                                                    <Badge tone={resultTone}>{resultLabel}</Badge>
                                                                                </div>
                                                                            ) : null}
                                                                            <div>
                                                                                <span className="opacity-70">Correct answer: </span>
                                                                                <span className="font-semibold text-tone-success">
                                                                                    {formatAnswer(item.correctAnswer)}
                                                                                </span>
                                                                            </div>
                                                                            {hasAttemptDetails ? (
                                                                                <>
                                                                                    <div>
                                                                                        <span className="opacity-70">Time taken: </span>
                                                                                        <span className={timeClass}>{fmtCompact(timeSeconds)}</span>
                                                                                    </div>
                                                                                    <div>
                                                                                        <span className="opacity-70">Marks: </span>
                                                                                        <span className={marksClass}>{formattedMarks}</span>
                                                                                    </div>
                                                                                    <div>
                                                                                        <span className="opacity-70">Paper status: </span>
                                                                                        <span className="font-medium">{formatPaletteStatus(item.paletteStatus)}</span>
                                                                                    </div>
                                                                                    {item.attemptStartedAt ? (
                                                                                        <div>
                                                                                            <span className="opacity-70">Attempted on: </span>
                                                                                            <span>{formatDateTimeIST(item.attemptStartedAt)} IST</span>
                                                                                        </div>
                                                                                    ) : null}
                                                                                </>
                                                                            ) : null}
                                                                        </div>
                                                                    </div>
                                                                ) : (
                                                                    <div className="report-print-controls mt-3">
                                                                        <UiButton
                                                                            variant="secondary"
                                                                            size="sm"
                                                                            style={{ borderColor: "rgba(16,185,129,0.5)", background: "rgba(16,185,129,0.1)" }}
                                                                            onClick={() =>
                                                                                setRevealedIds((prev) => ({
                                                                                    ...prev,
                                                                                    [itemKey]: true,
                                                                                }))
                                                                            }
                                                                        >
                                                                            Reveal answer
                                                                        </UiButton>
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
                                                                        <div className="text-xs font-semibold text-tone-warning">★ Your note</div>
                                                                        <div className="report-print-controls flex items-center gap-1.5">
                                                                            {!isEditing ? (
                                                                                <UiButton
                                                                                    variant="warning"
                                                                                    size="xs"
                                                                                    disabled={isBusy}
                                                                                    onClick={() => {
                                                                                        setEditingNoteKey(itemKey);
                                                                                        setDraftNote(item.note ?? "");
                                                                                        setActionError(null);
                                                                                    }}
                                                                                >
                                                                                    {item.note ? "Edit note" : "Add note"}
                                                                                </UiButton>
                                                                            ) : null}
                                                                            <UiButton
                                                                                variant="danger"
                                                                                size="xs"
                                                                                disabled={isBusy}
                                                                                onClick={() => void removeMark(item)}
                                                                            >
                                                                                Remove
                                                                            </UiButton>
                                                                        </div>
                                                                    </div>

                                                                    {isEditing ? (
                                                                        <div className="report-print-controls mt-2">
                                                                            <NoteTextarea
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
                                                                            />
                                                                            <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
                                                                                <UiButton
                                                                                    variant="ghost"
                                                                                    size="sm"
                                                                                    disabled={isBusy}
                                                                                    onClick={() => {
                                                                                        setEditingNoteKey(null);
                                                                                        setDraftNote("");
                                                                                    }}
                                                                                >
                                                                                    Cancel
                                                                                </UiButton>
                                                                                <UiButton
                                                                                    variant="primary"
                                                                                    size="sm"
                                                                                    disabled={isBusy}
                                                                                    onClick={() => void saveNote(item)}
                                                                                >
                                                                                    {isBusy ? "Saving…" : "Save note"}
                                                                                </UiButton>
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
                                                            </SurfaceCard>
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
                    <SurfaceCard
                        padding="sm"
                        className="report-print-controls fixed inset-x-3 bottom-4 z-50 mx-auto flex max-w-md items-center justify-between gap-3 shadow-2xl backdrop-blur-md"
                        style={{
                            background: "color-mix(in srgb, var(--card) 95%, transparent)",
                            bottom: "calc(1rem + env(safe-area-inset-bottom))",
                        }}
                    >
                        <div className="min-w-0 truncate text-xs" role="status">
                            Removed from Important Questions.
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                            <UiButton variant="primary" size="sm" onClick={() => void undoRemove()}>
                                Undo
                            </UiButton>
                            <UiButton
                                variant="secondary"
                                size="sm"
                                className="h-8 w-8 px-0"
                                aria-label="Dismiss notification"
                                onClick={() => setRemovedUndo(null)}
                            >
                                ×
                            </UiButton>
                        </div>
                    </SurfaceCard>
                ) : null}

                {mobilePdfReady ? (
                    <SurfaceCard
                        padding="sm"
                        className="report-print-controls fixed inset-x-3 bottom-4 z-50 mx-auto flex max-w-md items-center justify-between gap-3 shadow-2xl backdrop-blur-md"
                        style={{
                            borderColor: "rgba(59, 130, 246, 0.55)",
                            background: "color-mix(in srgb, var(--card) 95%, transparent)",
                            bottom: "calc(1rem + env(safe-area-inset-bottom))",
                        }}
                    >
                        <div className="min-w-0 text-xs leading-snug" role="status">
                            <div className="font-semibold">PDF ready to download</div>
                            <div className="opacity-75">Tap Open PDF, then choose Save as PDF.</div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                            <UiButton variant="primary" size="sm" onClick={triggerPrintNow}>
                                Open PDF
                            </UiButton>
                            <UiButton
                                variant="secondary"
                                size="sm"
                                className="h-8 w-8 px-0"
                                aria-label="Dismiss PDF notice"
                                onClick={() => setMobilePdfReady(false)}
                            >
                                ×
                            </UiButton>
                        </div>
                    </SurfaceCard>
                ) : null}
            </div>
        </MathJaxContext>
    );
}
