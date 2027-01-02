"use client";

import { MathJaxContext } from "better-react-mathjax";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { PaperJsonEditor } from "./PaperJsonEditor";
import { OptionContent, QuestionContent } from "@/components/common/MathText";
import { MediaImageGroup } from "@/components/common/QuestionMediaLayout";
import { AddQuestionJsonButton } from "./AddQuestionJsonButton";
import { QuestionDeleteButton } from "./QuestionDeleteButton";
import { SvgQuickInjectBar } from "./SvgQuickInjectBar";
import { ThemeIconToggle } from "@/components/home/ThemeIconToggle";
import { AutoHideStickyHeader } from "@/components/common/AutoHideStickyHeader";
import {
    cleanEditableQuestionJson,
    extractSvgMarkup,
    formatSvgByteSize,
    stripCodeFences,
    validateSvgOrError,
} from "@/lib/question-json";

type PaperQuestion = {
    id: string;
    index: number;
    issueCount: number;
    subjectName: string;
    topicName: string;
    questionText: string;
    imageUrls: string[];
    imageSvg: string | null;
    options: Array<{ key: string; text: string; imageUrl: string | null; imageSvg: string | null }>;
    markingSchemeType: "MAINS_SINGLE" | "MAINS_NUMERICAL" | "ADV_MULTI_CORRECT" | "ADV_NAT";
    correctAnswer: unknown;
};

type QuestionIssueItem = {
    id: string;
    source: "admin" | "student";
    createdAt: string;
    issue: string;
    details: string | null;
    attemptId: string | null;
    reporterName: string | null;
    reporterUsername: string | null;
};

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
    if (value == null) return "-";
    if (Array.isArray(value)) return value.map(String).join(", ");
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
        return String(value);
    }
    try {
        return JSON.stringify(value);
    } catch {
        return String(value);
    }
}

function isCorrectOption(markingSchemeType: PaperQuestion["markingSchemeType"], correctAnswer: unknown, key: string): boolean {
    if (markingSchemeType === "ADV_MULTI_CORRECT") {
        return Array.isArray(correctAnswer) ? correctAnswer.map(String).includes(key) : false;
    }
    if (markingSchemeType === "MAINS_SINGLE") {
        return String(correctAnswer) === key;
    }
    return false;
}

function coerceOptions(value: unknown): Array<{ key: string; text: string; imageUrl: string | null; imageSvg: string | null }> {
    if (Array.isArray(value)) {
        const out: Array<{ key: string; text: string; imageUrl: string | null; imageSvg: string | null }> = [];
        for (const item of value) {
            if (!item || typeof item !== "object") continue;
            const k = (item as { key?: unknown }).key;
            if (typeof k !== "string") continue;
            const t = (item as { text?: unknown }).text;
            const i = (item as { imageUrl?: unknown }).imageUrl;
            const svg = (item as { imageSvg?: unknown }).imageSvg;
            out.push({ key: k, text: typeof t === "string" ? t : "", imageUrl: typeof i === "string" ? i : null, imageSvg: typeof svg === "string" ? svg : null });
        }
        return out;
    }

    if (value && typeof value === "object") {
        return Object.entries(value as Record<string, unknown>).map(([key, raw]) => {
            if (typeof raw === "string") return { key, text: raw, imageUrl: null as string | null, imageSvg: null as string | null };
            if (raw && typeof raw === "object") {
                const t = (raw as { text?: unknown }).text;
                const i = (raw as { imageUrl?: unknown }).imageUrl;
                const svg = (raw as { imageSvg?: unknown }).imageSvg;
                return {
                    key,
                    text: typeof t === "string" ? t : "",
                    imageUrl: typeof i === "string" ? i : null,
                    imageSvg: typeof svg === "string" ? svg : null,
                };
            }
            return { key, text: "", imageUrl: null as string | null, imageSvg: null as string | null };
        });
    }

    return [];
}

function asStringArray(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    return value.map(String).map((v) => v.trim()).filter(Boolean);
}

const EMPTY_OPTION_RENDER: Record<"A" | "B" | "C" | "D", boolean> = {
    A: false,
    B: false,
    C: false,
    D: false,
};

function coerceMarkingScheme(raw: unknown): PaperQuestion["markingSchemeType"] | null {
    return raw === "MAINS_SINGLE" ||
        raw === "MAINS_NUMERICAL" ||
        raw === "ADV_MULTI_CORRECT" ||
        raw === "ADV_NAT"
        ? raw
        : null;
}

export function AdminPaperViewerClient({
    testId,
    testTitle,
    questions,
    subjects,
}: {
    testId: string;
    testTitle: string;
    questions: PaperQuestion[];
    subjects: Array<{ id: number; name: string }>;
}) {
    const [viewerQuestions, setViewerQuestions] = useState<PaperQuestion[]>(questions);
    const [paperTitle, setPaperTitle] = useState(testTitle);
    const [paperTitleDraft, setPaperTitleDraft] = useState(testTitle);
    const [editingPaperTitle, setEditingPaperTitle] = useState(false);
    const [savingPaperTitle, setSavingPaperTitle] = useState(false);
    const [paperTitleError, setPaperTitleError] = useState<string | null>(null);
    const [paperTitleSuccess, setPaperTitleSuccess] = useState<string | null>(null);
    const [issueOpenForQuestionId, setIssueOpenForQuestionId] = useState<string | null>(null);
    const [editOpenForQuestionId, setEditOpenForQuestionId] = useState<string | null>(null);
    const [loadingEdit, setLoadingEdit] = useState(false);
    const [savingEdit, setSavingEdit] = useState(false);
    const [copyingCardId, setCopyingCardId] = useState<string | null>(null);
    const [copiedCardId, setCopiedCardId] = useState<string | null>(null);
    const [mode, setMode] = useState<"view" | "edit">("view");
    const [paperJsonOpen, setPaperJsonOpen] = useState(false);
    const [subjectFilter, setSubjectFilter] = useState<string>("all");
    const [onlyWithIssues, setOnlyWithIssues] = useState(false);
    const [editUiMode, setEditUiMode] = useState<"json" | "form">("form");
    const [livePreview, setLivePreview] = useState(false);
    const [renderQuestionPreview, setRenderQuestionPreview] = useState(false);
    const [renderOptionPreview, setRenderOptionPreview] = useState<Record<"A" | "B" | "C" | "D", boolean>>(() => ({ ...EMPTY_OPTION_RENDER }));

    function resetEditorPreviewState() {
        setLivePreview(false);
        setRenderQuestionPreview(false);
        setRenderOptionPreview({ ...EMPTY_OPTION_RENDER });
    }
    const [editError, setEditError] = useState<string | null>(null);
    const [editSuccess, setEditSuccess] = useState<string | null>(null);
    const [editRaw, setEditRaw] = useState("");
    const [issue, setIssue] = useState("Wrong answer");
    const [details, setDetails] = useState("");
    const [sendingIssue, setSendingIssue] = useState(false);
    const [issueError, setIssueError] = useState<string | null>(null);
    const [issueSavedForQuestionId, setIssueSavedForQuestionId] = useState<Record<string, boolean>>({});
    const [issuesOpenForQuestionId, setIssuesOpenForQuestionId] = useState<string | null>(null);
    const [loadingIssuesForQuestionId, setLoadingIssuesForQuestionId] = useState<string | null>(null);
    const [clearingIssuesForQuestionId, setClearingIssuesForQuestionId] = useState<string | null>(null);
    const [issuesErrorForQuestionId, setIssuesErrorForQuestionId] = useState<Record<string, string | null>>({});
    const [issuesByQuestionId, setIssuesByQuestionId] = useState<Record<string, QuestionIssueItem[]>>({});
    const [issueCountByQuestionId, setIssueCountByQuestionId] = useState<Record<string, number>>(() => {
        const seeded: Record<string, number> = {};
        for (const q of questions) seeded[q.id] = q.issueCount;
        return seeded;
    });
    const questionCardRefs = useRef<Record<string, HTMLDivElement | null>>({});

    function scrollToQuestionCard(questionId: string) {
        const target = questionCardRefs.current[questionId];
        if (!target) return;
        target.scrollIntoView({ behavior: "smooth", block: "start" });
        target.focus({ preventScroll: true });
    }

    const issueQuestion = useMemo(
        () => viewerQuestions.find((q) => q.id === issueOpenForQuestionId) ?? null,
        [viewerQuestions, issueOpenForQuestionId],
    );

    const parsedEditRaw = useMemo(() => {
        const cleaned = stripCodeFences(editRaw);
        if (!cleaned) return null;
        try {
            const parsed = JSON.parse(cleaned) as unknown;
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
            return parsed as Record<string, unknown>;
        } catch {
            return null;
        }
    }, [editRaw]);

    const subjectTabs = useMemo(() => {
        const counts = new Map<string, number>();
        for (const q of viewerQuestions) {
            counts.set(q.subjectName, (counts.get(q.subjectName) ?? 0) + 1);
        }
        return Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
    }, [viewerQuestions]);

    const totalQuestionsWithIssues = useMemo(
        () => viewerQuestions.filter((q) => (issueCountByQuestionId[q.id] ?? 0) > 0).length,
        [viewerQuestions, issueCountByQuestionId],
    );

    const visibleQuestions = useMemo(
        () =>
            viewerQuestions.filter((q) => {
                if (subjectFilter !== "all" && q.subjectName !== subjectFilter) return false;
                if (onlyWithIssues && (issueCountByQuestionId[q.id] ?? 0) === 0) return false;
                return true;
            }),
        [viewerQuestions, subjectFilter, onlyWithIssues, issueCountByQuestionId],
    );

    useEffect(() => {
        if (mode === "view") {
            setEditOpenForQuestionId(null);
            setEditError(null);
            setEditSuccess(null);
            setEditRaw("");
            setEditUiMode("form");
            resetEditorPreviewState();
        }
    }, [mode]);

    async function savePaperTitle(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (savingPaperTitle) return;

        const nextTitle = paperTitleDraft.trim();
        if (!nextTitle) {
            setPaperTitleError("Paper title is required.");
            setPaperTitleSuccess(null);
            return;
        }

        setSavingPaperTitle(true);
        setPaperTitleError(null);
        setPaperTitleSuccess(null);

        try {
            const response = await fetch(`/api/admin/tests/${testId}`, {
                method: "PATCH",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ title: nextTitle }),
            });
            const result = await response.json().catch(() => null) as {
                error?: string;
                paper?: { title?: string };
            } | null;

            if (!response.ok) {
                throw new Error(result?.error ?? `Failed to save title (${response.status})`);
            }

            const savedTitle = result?.paper?.title?.trim() || nextTitle;
            setPaperTitle(savedTitle);
            setPaperTitleDraft(savedTitle);
            setEditingPaperTitle(false);
            setPaperTitleSuccess("Paper title saved.");
        } catch (error) {
            setPaperTitleError(error instanceof Error ? error.message : "Failed to save paper title.");
        } finally {
            setSavingPaperTitle(false);
        }
    }

    function updateEditPayload(mutator: (payload: Record<string, unknown>) => void) {
        let payload: Record<string, unknown>;
        try {
            const parsed = JSON.parse(stripCodeFences(editRaw)) as unknown;
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
                throw new Error("Invalid JSON");
            }
            payload = parsed as Record<string, unknown>;
        } catch {
            setEditError("Invalid JSON. Switch to JSON / Code mode and fix syntax first.");
            return;
        }

        mutator(payload);
        setEditRaw(JSON.stringify(payload, null, 2));
        setEditError(null);
    }

    function updateEditOptionField(optionKey: string, patch: { text?: string; imageUrl?: string | null; imageSvg?: string | null }) {
        updateEditPayload((payload) => {
            const nextOptions = coerceOptions(payload.options);
            const existingIndex = nextOptions.findIndex((opt) => opt.key === optionKey);

            if (existingIndex >= 0) {
                const prev = nextOptions[existingIndex];
                nextOptions[existingIndex] = {
                    ...prev,
                    text: patch.text !== undefined ? patch.text : prev.text,
                    imageUrl: patch.imageUrl !== undefined ? patch.imageUrl : prev.imageUrl,
                    imageSvg: patch.imageSvg !== undefined ? patch.imageSvg : prev.imageSvg,
                };
            } else {
                nextOptions.push({
                    key: optionKey,
                    text: patch.text ?? "",
                    imageUrl: patch.imageUrl ?? null,
                    imageSvg: patch.imageSvg ?? null,
                });
            }

            payload.options = nextOptions.map((opt) => ({
                key: opt.key,
                text: opt.text,
                ...(opt.imageUrl ? { imageUrl: opt.imageUrl } : {}),
                imageSvg: opt.imageSvg ?? null,
            }));
        });
    }

    async function pasteSvgToField(target: "question" | "A" | "B" | "C" | "D") {
        try {
            const clip = await navigator.clipboard.readText();
            const extracted = extractSvgMarkup(clip);
            if (!extracted) {
                setEditError("Clipboard is empty.");
                setEditSuccess(null);
                return;
            }
            const err = validateSvgOrError(extracted);
            if (err) {
                setEditError(err);
                setEditSuccess(null);
                return;
            }
            if (target === "question") {
                updateEditPayload((payload) => { payload.imageSvg = extracted; });
                setEditSuccess(`Question SVG pasted (${formatSvgByteSize(extracted)}).`);
            } else {
                updateEditOptionField(target, { imageSvg: extracted });
                setEditSuccess(`Option ${target} SVG pasted (${formatSvgByteSize(extracted)}).`);
            }
            setEditError(null);
        } catch {
            setEditError("Could not read clipboard. Paste raw <svg>…</svg> directly into the SVG box.");
            setEditSuccess(null);
        }
    }

    async function loadQuestionIssues(questionId: string) {
        setLoadingIssuesForQuestionId(questionId);
        setIssuesErrorForQuestionId((prev) => ({ ...prev, [questionId]: null }));
        try {
            const res = await fetch(`/api/admin/questions/${questionId}/issue`, { cache: "no-store" });
            if (!res.ok) {
                const txt = await res.text().catch(() => "");
                throw new Error(`${res.status} ${res.statusText} ${txt}`);
            }

            const data = (await res.json()) as { reports?: QuestionIssueItem[] };
            const reports = Array.isArray(data.reports) ? data.reports : [];
            setIssuesByQuestionId((prev) => ({ ...prev, [questionId]: reports }));
            setIssueCountByQuestionId((prev) => ({ ...prev, [questionId]: reports.length }));
        } catch (e) {
            setIssuesErrorForQuestionId((prev) => ({
                ...prev,
                [questionId]: e instanceof Error ? e.message : "Failed to load issue reports",
            }));
        } finally {
            setLoadingIssuesForQuestionId((prev) => (prev === questionId ? null : prev));
        }
    }

    async function clearQuestionIssues(questionId: string) {
        const reportCount = issuesByQuestionId[questionId]?.length ?? 0;
        if (!reportCount || clearingIssuesForQuestionId) return;
        if (!window.confirm(`Clear all ${reportCount} issue report${reportCount === 1 ? "" : "s"} for this question?`)) return;

        setClearingIssuesForQuestionId(questionId);
        setIssuesErrorForQuestionId((prev) => ({ ...prev, [questionId]: null }));
        try {
            const res = await fetch(`/api/admin/questions/${questionId}/issue`, { method: "DELETE" });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error ?? "Failed to clear issue reports");
            setIssuesByQuestionId((prev) => ({ ...prev, [questionId]: [] }));
            setIssueCountByQuestionId((prev) => ({ ...prev, [questionId]: 0 }));
            setIssueSavedForQuestionId((prev) => ({ ...prev, [questionId]: false }));
        } catch (e) {
            setIssuesErrorForQuestionId((prev) => ({
                ...prev,
                [questionId]: e instanceof Error ? e.message : "Failed to clear issue reports",
            }));
        } finally {
            setClearingIssuesForQuestionId(null);
        }
    }

    async function toggleQuestionIssues(questionId: string) {
        if (issuesOpenForQuestionId === questionId) {
            setIssuesOpenForQuestionId(null);
            return;
        }

        setIssuesOpenForQuestionId(questionId);
        await loadQuestionIssues(questionId);
    }

    async function copyCardQuestionJson(questionId: string) {
        if (copyingCardId) return;
        setCopyingCardId(questionId);
        try {
            const res = await fetch(`/api/admin/questions/${questionId}`, { cache: "no-store" });
            if (!res.ok) throw new Error("Failed to load question JSON");
            const data = (await res.json()) as { question: Record<string, unknown> };
            const clean = cleanEditableQuestionJson(data.question);
            await navigator.clipboard.writeText(JSON.stringify(clean, null, 2));
            setCopiedCardId(questionId);
            window.setTimeout(() => {
                setCopiedCardId((curr) => (curr === questionId ? null : curr));
            }, 2000);
        } catch {
            // Silently ignore copy failure; user can open Edit JSON directly.
        } finally {
            setCopyingCardId(null);
        }
    }

    async function openEdit(questionId: string) {
        if (editOpenForQuestionId === questionId) {
            setEditOpenForQuestionId(null);
            setEditError(null);
            setEditSuccess(null);
            setEditRaw("");
            return;
        }

        setEditOpenForQuestionId(questionId);
        setEditUiMode("form");
        resetEditorPreviewState();
        setEditError(null);
        setEditSuccess(null);
        setEditRaw("");
        setLoadingEdit(true);

        try {
            const res = await fetch(`/api/admin/questions/${questionId}`, { cache: "no-store" });
            if (!res.ok) {
                const txt = await res.text().catch(() => "");
                throw new Error(`${res.status} ${res.statusText} ${txt}`);
            }

            const data = (await res.json()) as { question: Record<string, unknown> };
            const clean = cleanEditableQuestionJson(data.question);
            setEditRaw(JSON.stringify(clean, null, 2));
        } catch (e) {
            setEditError(e instanceof Error ? e.message : "Failed to load question for edit");
        } finally {
            setLoadingEdit(false);
        }
    }

    async function saveEdit() {
        if (!editOpenForQuestionId || savingEdit) return;

        let payload: unknown;
        try {
            payload = JSON.parse(stripCodeFences(editRaw));
        } catch {
            setEditError("Invalid JSON. Fix the syntax before saving.");
            return;
        }

        setSavingEdit(true);
        setEditError(null);
        setEditSuccess(null);

        try {
            const res = await fetch(`/api/admin/questions/${editOpenForQuestionId}`, {
                method: "PUT",
                headers: { "content-type": "application/json" },
                body: JSON.stringify(payload),
            });
            if (!res.ok) {
                const txt = await res.text().catch(() => "");
                throw new Error(`${res.status} ${res.statusText} ${txt}`);
            }

            const data = (await res.json()) as {
                question: {
                    id: string;
                    topicName: string;
                    questionText: string;
                    imageUrls: unknown;
                    imageSvg: string | null;
                    options: unknown;
                    correctAnswer: unknown;
                    markingSchemeType: "MAINS_SINGLE" | "MAINS_NUMERICAL" | "ADV_MULTI_CORRECT" | "ADV_NAT";
                    subjectName: string;
                };
            };

            setViewerQuestions((prev) => prev.map((q) => {
                if (q.id !== editOpenForQuestionId) return q;
                return {
                    ...q,
                    subjectName: data.question.subjectName,
                    topicName: data.question.topicName,
                    questionText: data.question.questionText,
                    imageUrls: asStringArray(data.question.imageUrls),
                    imageSvg: data.question.imageSvg,
                    options: coerceOptions(data.question.options),
                    markingSchemeType: data.question.markingSchemeType,
                    correctAnswer: data.question.correctAnswer,
                };
            }));

            const savedQuestionId = editOpenForQuestionId;
            setEditOpenForQuestionId(null);
            setEditError(null);
            setEditSuccess(null);
            setEditRaw("");
            setEditUiMode("form");
            resetEditorPreviewState();
            window.setTimeout(() => scrollToQuestionCard(savedQuestionId), 0);
        } catch (e) {
            setEditError(e instanceof Error ? e.message : "Failed to save question");
        } finally {
            setSavingEdit(false);
        }
    }

    async function pasteEditJson() {
        if (loadingEdit || savingEdit) return;
        try {
            const clip = await navigator.clipboard.readText();
            const cleaned = stripCodeFences(clip);
            if (!cleaned) {
                setEditError("Clipboard is empty.");
                setEditSuccess(null);
                return;
            }
            try {
                const parsed = JSON.parse(cleaned) as Record<string, unknown>;
                // Preserve subjectId if pasted JSON omitted it.
                const currentSubjectId = parsedEditRaw?.subjectId;
                if (parsed.subjectId === undefined && typeof currentSubjectId === "number") {
                    parsed.subjectId = currentSubjectId;
                }
                setEditRaw(JSON.stringify(parsed, null, 2));
                setEditError(null);
                setEditSuccess("Pasted and formatted JSON from clipboard.");
            } catch {
                setEditRaw(cleaned);
                setEditSuccess(null);
                setEditError("Pasted text is not valid JSON yet — check syntax.");
            }
        } catch {
            setEditError("Could not read clipboard. Paste inside the code box with Ctrl/Cmd+V.");
            setEditSuccess(null);
        }
    }

    function formatEditJson() {
        try {
            setEditRaw(JSON.stringify(JSON.parse(stripCodeFences(editRaw)), null, 2));
            setEditError(null);
            setEditSuccess("JSON formatted.");
        } catch {
            setEditError("Invalid JSON syntax.");
            setEditSuccess(null);
        }
    }

    async function copyEditJson() {
        if (!editRaw.trim()) return;
        setEditError(null);
        try {
            await navigator.clipboard.writeText(editRaw);
            setEditSuccess("JSON copied to clipboard.");
        } catch {
            setEditError("Could not copy JSON. Please copy manually.");
        }
    }

    async function submitIssue() {
        if (!issueQuestion || sendingIssue) return;

        const trimmedIssue = issue.trim();
        const trimmedDetails = details.trim();
        if (!trimmedIssue) {
            setIssueError("Issue title is required.");
            return;
        }

        setSendingIssue(true);
        setIssueError(null);
        try {
            const res = await fetch(`/api/admin/questions/${issueQuestion.id}/issue`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                    issue: trimmedIssue,
                    details: trimmedDetails ? trimmedDetails : undefined,
                }),
            });
            if (!res.ok) {
                const txt = await res.text().catch(() => "");
                throw new Error(`${res.status} ${res.statusText} ${txt}`);
            }

            setIssueSavedForQuestionId((prev) => ({ ...prev, [issueQuestion.id]: true }));
            setIssueCountByQuestionId((prev) => ({
                ...prev,
                [issueQuestion.id]: Math.max(1, (prev[issueQuestion.id] ?? 0) + 1),
            }));
            setIssuesByQuestionId((prev) => {
                const next = { ...prev };
                delete next[issueQuestion.id];
                return next;
            });
            if (issuesOpenForQuestionId === issueQuestion.id) {
                void loadQuestionIssues(issueQuestion.id);
            }
            setIssueOpenForQuestionId(null);
            setDetails("");
            setIssue("Wrong answer");
        } catch (e) {
            setIssueError(e instanceof Error ? e.message : "Failed to submit issue");
        } finally {
            setSendingIssue(false);
        }
    }

    return (
        <MathJaxContext config={mathjaxConfig}>
            <div className="min-h-screen flex flex-col">
                <AutoHideStickyHeader
                    style={{
                        borderColor: "var(--border)",
                        background: "color-mix(in srgb, var(--background) 88%, transparent)",
                    }}
                >
                    <div className="mx-auto w-full min-w-0 max-w-5xl px-3 sm:px-4 py-1.5">
                        <div className="rounded-xl border px-3 py-2" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                            <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
                                <div className="flex flex-wrap items-center gap-2">
                                    <Link
                                        href="/admin"
                                        className="inline-flex items-center gap-2 shrink-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
                                    >
                                        <div
                                            className="inline-flex h-7 w-7 items-center justify-center rounded-full border text-[11px] font-semibold"
                                            style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                        >
                                            A
                                        </div>
                                        <span className="text-sm sm:text-base font-semibold whitespace-nowrap">Admin panel</span>
                                    </Link>

                                    <Link
                                        href="/admin/papers"
                                        className="inline-flex shrink-0 items-center justify-center h-8 rounded-full border px-3 text-[11px] sm:text-xs whitespace-nowrap ui-click"
                                        style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                    >
                                        ← Papers
                                    </Link>

                                    <Link
                                        href={`/admin/consolidated?testId=${testId}`}
                                        className="inline-flex shrink-0 items-center justify-center h-8 rounded-full border px-3 text-[11px] sm:text-xs whitespace-nowrap ui-click"
                                        style={{ borderColor: "var(--border)", background: "transparent" }}
                                    >
                                        Consolidated
                                    </Link>

                                    <Link
                                        href="/admin/issues"
                                        className="inline-flex shrink-0 items-center justify-center h-8 rounded-full border px-3 text-[11px] sm:text-xs whitespace-nowrap ui-click"
                                        style={{ borderColor: "var(--border)", background: "transparent" }}
                                    >
                                        Issues
                                    </Link>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                    <button
                                        type="button"
                                        className="inline-flex shrink-0 items-center justify-center h-8 rounded-full border px-3 text-[11px] sm:text-xs font-medium whitespace-nowrap ui-click"
                                        style={{
                                            borderColor: mode === "edit" ? "rgba(59, 130, 246, 0.5)" : "var(--border)",
                                            background: mode === "edit"
                                                ? "linear-gradient(135deg, rgba(37,99,235,0.95), rgba(14,165,233,0.9))"
                                                : "var(--muted)",
                                            color: mode === "edit" ? "#e0f2fe" : undefined,
                                        }}
                                        onClick={() => setMode((prev) => (prev === "view" ? "edit" : "view"))}
                                    >
                                        {mode === "edit" ? "Editing (JSON / SVG)" : "Edit mode"}
                                    </button>

                                    <button
                                        type="button"
                                        className="inline-flex shrink-0 items-center justify-center h-8 rounded-full border px-3 text-[11px] sm:text-xs whitespace-nowrap ui-click"
                                        style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                        onClick={() => setPaperJsonOpen(true)}
                                    >
                                        {mode === "view" ? "View whole JSON" : "Edit whole JSON"}
                                    </button>

                                    {mode === "edit" ? <AddQuestionJsonButton paperType="main" paperId={testId} subjects={subjects} /> : null}

                                    <ThemeIconToggle />
                                </div>
                            </div>
                        </div>
                    </div>
                </AutoHideStickyHeader>

                <main className="mx-auto w-full min-w-0 max-w-5xl px-4 py-8">
                    <div className="mb-4 min-w-0 rounded-lg border px-4 py-3" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                        {editingPaperTitle ? (
                            <form onSubmit={savePaperTitle} className="flex flex-wrap items-end gap-2.5">
                                <div className="min-w-0 basis-full sm:basis-auto sm:flex-1">
                                    <label htmlFor="paper-title" className="mb-1 block text-xs font-medium opacity-75">
                                        Paper title
                                    </label>
                                    <input
                                        id="paper-title"
                                        autoFocus
                                        required
                                        maxLength={256}
                                        value={paperTitleDraft}
                                        onChange={(event) => setPaperTitleDraft(event.target.value)}
                                        className="h-10 w-full rounded-lg border px-3 text-sm outline-none focus:ring-2 focus:ring-sky-500"
                                        style={{ borderColor: "var(--border)", background: "var(--background)", color: "var(--foreground)" }}
                                    />
                                </div>
                                <button
                                    type="submit"
                                    disabled={savingPaperTitle}
                                    className="inline-flex h-10 items-center justify-center rounded-lg border px-4 text-sm font-medium disabled:opacity-60 ui-click"
                                    style={{ borderColor: "rgba(59,130,246,.55)", background: "linear-gradient(135deg, rgba(37,99,235,.95), rgba(14,165,233,.9))", color: "#e0f2fe" }}
                                >
                                    {savingPaperTitle ? "Saving…" : "Save title"}
                                </button>
                                <button
                                    type="button"
                                    disabled={savingPaperTitle}
                                    className="inline-flex h-10 items-center justify-center rounded-lg border px-4 text-sm disabled:opacity-60 ui-click"
                                    style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                    onClick={() => {
                                        setPaperTitleDraft(paperTitle);
                                        setEditingPaperTitle(false);
                                        setPaperTitleError(null);
                                    }}
                                >
                                    Cancel
                                </button>
                            </form>
                        ) : (
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="min-w-0">
                                    <h1 className="min-w-0 break-words text-sm font-semibold sm:text-base" title={paperTitle}>
                                        {paperTitle}
                                    </h1>
                                    <p className="mt-0.5 text-xs opacity-65">
                                        {viewerQuestions.length} question{viewerQuestions.length === 1 ? "" : "s"} · SVG &amp; JSON code editing enabled (legacy images on old papers remain preserved)
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg border px-3 text-xs font-medium ui-click"
                                    style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                    onClick={() => {
                                        setPaperTitleDraft(paperTitle);
                                        setEditingPaperTitle(true);
                                        setPaperTitleError(null);
                                        setPaperTitleSuccess(null);
                                    }}
                                >
                                    Edit title
                                </button>
                            </div>
                        )}
                        {paperTitleError ? <p className="mt-2 text-sm text-tone-danger" role="alert">{paperTitleError}</p> : null}
                        {paperTitleSuccess ? <p className="mt-2 text-sm text-tone-success" role="status">{paperTitleSuccess}</p> : null}
                    </div>

                    {viewerQuestions.length > 0 ? (
                        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                            <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => setSubjectFilter("all")}
                                    className="inline-flex h-8 items-center justify-center rounded-full border px-3 text-xs font-medium whitespace-nowrap ui-click"
                                    style={subjectFilter === "all"
                                        ? {
                                            borderColor: "var(--accent-border)",
                                            background: "var(--accent-bg-strong)",
                                            color: "var(--accent-fg)",
                                        }
                                        : { borderColor: "var(--border)", background: "var(--muted)" }}
                                >
                                    All ({viewerQuestions.length})
                                </button>
                                {subjectTabs.map((sub) => (
                                    <button
                                        key={sub.name}
                                        type="button"
                                        onClick={() => setSubjectFilter(sub.name)}
                                        className="inline-flex h-8 items-center justify-center rounded-full border px-3 text-xs font-medium whitespace-nowrap ui-click"
                                        style={subjectFilter === sub.name
                                            ? {
                                                borderColor: "var(--accent-border)",
                                                background: "var(--accent-bg-strong)",
                                                color: "var(--accent-fg)",
                                            }
                                            : { borderColor: "var(--border)", background: "var(--muted)" }}
                                    >
                                        {sub.name} ({sub.count})
                                    </button>
                                ))}
                                {totalQuestionsWithIssues > 0 ? (
                                    <button
                                        type="button"
                                        onClick={() => setOnlyWithIssues((prev) => !prev)}
                                        className="inline-flex h-8 items-center justify-center rounded-full border px-3 text-xs font-medium whitespace-nowrap ui-click"
                                        style={onlyWithIssues
                                            ? {
                                                borderColor: "var(--danger-border)",
                                                background: "var(--danger-bg-strong)",
                                                color: "var(--danger-fg)",
                                            }
                                            : { borderColor: "var(--danger-border)", background: "transparent", color: "var(--danger-fg)" }}
                                    >
                                        With issues ({totalQuestionsWithIssues})
                                    </button>
                                ) : null}
                            </div>
                            <span className="text-xs opacity-65">
                                Showing {visibleQuestions.length} of {viewerQuestions.length}
                            </span>
                        </div>
                    ) : null}

                    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
                        {visibleQuestions.map((q) => {
                            const isEditing = editOpenForQuestionId === q.id;
                            const editPayload = isEditing ? parsedEditRaw : null;
                            const editOptions = editPayload ? coerceOptions(editPayload.options) : [];
                            const isNumericalEditQuestion = editPayload
                                ? editPayload.markingSchemeType === "MAINS_NUMERICAL" || editPayload.markingSchemeType === "ADV_NAT"
                                : false;
                            const editScheme = editPayload ? (coerceMarkingScheme(editPayload.markingSchemeType) ?? q.markingSchemeType) : null;
                            const display: PaperQuestion = isEditing && livePreview && editPayload && editScheme
                                ? {
                                    ...q,
                                    topicName: typeof editPayload.topicName === "string" ? editPayload.topicName : q.topicName,
                                    questionText: typeof editPayload.questionText === "string" ? editPayload.questionText : q.questionText,
                                    imageUrls: editPayload.imageUrls === undefined ? q.imageUrls : asStringArray(editPayload.imageUrls),
                                    imageSvg: typeof editPayload.imageSvg === "string" ? editPayload.imageSvg : null,
                                    options: editOptions,
                                    markingSchemeType: editScheme,
                                    correctAnswer: editPayload.correctAnswer,
                                }
                                : q;

                            const hasSvgMedia = Boolean(display.imageSvg?.trim()) || display.options.some((o) => Boolean(o.imageSvg?.trim()));
                            const hasLegacyImages = display.imageUrls.length > 0 || display.options.some((o) => Boolean(o.imageUrl?.trim()));
                            const editLegacyQuestionUrls = editPayload ? asStringArray(editPayload.imageUrls) : [];
                            const optionSvgMap = Object.fromEntries(
                                editOptions.map((opt) => [opt.key, opt.imageSvg]),
                            ) as Partial<Record<"A" | "B" | "C" | "D", string | null>>;

                            return (
                                <div
                                    key={q.id}
                                    id={`question-card-${q.id}`}
                                    ref={(node) => {
                                        questionCardRefs.current[q.id] = node;
                                    }}
                                    tabIndex={-1}
                                    className="w-full min-w-0 rounded-lg border p-4"
                                    style={{ borderColor: isEditing ? "rgba(59, 130, 246, 0.55)" : "var(--border)", background: "var(--card)" }}
                                >
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                        <div className="flex flex-wrap items-center gap-2 text-xs">
                                            <span className="opacity-75">
                                                Q{q.index} · {q.subjectName} · {display.topicName}
                                            </span>
                                            {hasSvgMedia ? (
                                                <span
                                                    className="inline-flex h-5 items-center rounded-full border px-2 text-[10px] font-medium"
                                                    style={{ borderColor: "var(--success-border)", background: "var(--success-bg)", color: "var(--success-fg)" }}
                                                >
                                                    SVG
                                                </span>
                                            ) : null}
                                            {hasLegacyImages ? (
                                                <span
                                                    className="inline-flex h-5 items-center rounded-full border px-2 text-[10px] opacity-75"
                                                    style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                                >
                                                    Legacy image
                                                </span>
                                            ) : null}
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2 justify-start sm:justify-end">
                                            {mode === "edit" ? (
                                                <>
                                                    <button
                                                        type="button"
                                                        className="inline-flex items-center justify-center h-9 rounded-full border px-3 text-xs font-medium whitespace-nowrap ui-click"
                                                        style={isEditing
                                                            ? {
                                                                borderColor: "rgba(59, 130, 246, 0.55)",
                                                                background: "linear-gradient(135deg, rgba(37,99,235,0.95), rgba(14,165,233,0.9))",
                                                                color: "#e0f2fe",
                                                            }
                                                            : { borderColor: "var(--border)", background: "var(--muted)" }}
                                                        onClick={() => void openEdit(q.id)}
                                                    >
                                                        {isEditing ? "Close editor" : "Edit JSON / SVG"}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="inline-flex items-center justify-center h-9 rounded-full border px-3 text-xs whitespace-nowrap ui-click"
                                                        style={{ borderColor: "var(--border)", background: "transparent" }}
                                                        onClick={() => void copyCardQuestionJson(q.id)}
                                                        disabled={copyingCardId === q.id}
                                                    >
                                                        {copiedCardId === q.id ? "Copied ✓" : copyingCardId === q.id ? "Copying…" : "Copy JSON"}
                                                    </button>
                                                    <QuestionDeleteButton
                                                        endpoint={`/api/admin/tests/${testId}/questions/${q.id}`}
                                                        confirmText={`Remove Q${q.index} from this paper? The question and its recorded attempt history will be retained.`}
                                                    />
                                                </>
                                            ) : null}
                                            {issueSavedForQuestionId[q.id] ? (
                                                <span
                                                    className="text-xs rounded-full border px-2 py-0.5"
                                                    style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                                >
                                                    Issue reported
                                                </span>
                                            ) : null}
                                            <button
                                                type="button"
                                                className="inline-flex items-center justify-center h-9 rounded-full border px-3 text-xs whitespace-nowrap ui-click"
                                                style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                                onClick={() => {
                                                    setIssueError(null);
                                                    setIssue("Wrong answer");
                                                    setDetails("");
                                                    setIssueOpenForQuestionId(q.id);
                                                }}
                                            >
                                                Report issue
                                            </button>
                                            <button
                                                type="button"
                                                className="inline-flex items-center justify-center h-9 rounded-full border px-3 text-xs whitespace-nowrap ui-click"
                                                style={(issueCountByQuestionId[q.id] ?? 0) > 0 || issueSavedForQuestionId[q.id] || issuesOpenForQuestionId === q.id
                                                    ? {
                                                        borderColor: "var(--danger-border)",
                                                        background: "var(--danger-bg-strong)",
                                                        color: "var(--danger-fg)",
                                                    }
                                                    : { borderColor: "var(--border)", background: "var(--muted)" }}
                                                onClick={() => void toggleQuestionIssues(q.id)}
                                                disabled={loadingIssuesForQuestionId === q.id}
                                            >
                                                {loadingIssuesForQuestionId === q.id
                                                    ? "Loading issues..."
                                                    : issuesOpenForQuestionId === q.id
                                                        ? `Hide issues (${issueCountByQuestionId[q.id] ?? 0})`
                                                        : `Issues (${issueCountByQuestionId[q.id] ?? 0})`}
                                            </button>
                                        </div>
                                    </div>

                                    {issuesOpenForQuestionId === q.id ? (
                                        <div className="mt-3 rounded border p-3" style={{ borderColor: "var(--border)", background: "var(--muted)" }}>
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div className="text-xs font-semibold">Reported issues for this question</div>
                                                {(issuesByQuestionId[q.id] ?? []).length ? (
                                                    <button
                                                        type="button"
                                                        className="inline-flex items-center justify-center h-7 rounded-full border px-2.5 text-[11px] ui-click disabled:opacity-60"
                                                        style={{ borderColor: "var(--danger-border)", background: "var(--danger-bg)", color: "var(--danger-fg)" }}
                                                        onClick={() => void clearQuestionIssues(q.id)}
                                                        disabled={clearingIssuesForQuestionId !== null}
                                                    >
                                                        {clearingIssuesForQuestionId === q.id ? "Clearing…" : "Clear reports"}
                                                    </button>
                                                ) : null}
                                            </div>
                                            {issuesErrorForQuestionId[q.id] ? (
                                                <div className="mt-2 text-xs text-tone-danger">{issuesErrorForQuestionId[q.id]}</div>
                                            ) : null}
                                            {loadingIssuesForQuestionId === q.id ? (
                                                <div className="mt-2 text-xs opacity-70">Loading...</div>
                                            ) : null}
                                            {!loadingIssuesForQuestionId && !issuesErrorForQuestionId[q.id] ? (
                                                (issuesByQuestionId[q.id] ?? []).length ? (
                                                    <div className="mt-2 grid gap-2">
                                                        {(issuesByQuestionId[q.id] ?? []).map((item) => (
                                                            <div
                                                                key={item.id}
                                                                className="rounded border p-2 text-xs"
                                                                style={{ borderColor: "var(--border)", background: "var(--card)" }}
                                                            >
                                                                <div className="flex flex-wrap items-center gap-2 opacity-80">
                                                                    <span className="rounded-full border px-2 py-0.5" style={{ borderColor: "var(--border)", background: "var(--muted)" }}>
                                                                        {item.source}
                                                                    </span>
                                                                    <span>
                                                                        {new Intl.DateTimeFormat("en-IN", {
                                                                            dateStyle: "medium",
                                                                            timeStyle: "short",
                                                                            timeZone: "Asia/Kolkata",
                                                                        }).format(new Date(item.createdAt))}
                                                                    </span>
                                                                    {item.reporterUsername ? <span>by {item.reporterUsername}</span> : null}
                                                                </div>
                                                                <div className="mt-1 font-medium">{item.issue}</div>
                                                                {item.details ? <div className="mt-1 opacity-80">{item.details}</div> : null}
                                                            </div>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <div className="mt-2 text-xs opacity-70">No issues reported for this question yet.</div>
                                                )
                                            ) : null}
                                        </div>
                                    ) : null}

                                    {!(isEditing && mode === "edit") ? (
                                        <>
                                            <div className="mt-4 text-base leading-relaxed">
                                                <QuestionContent text={display.questionText} imageUrls={display.imageUrls} imageSvg={display.imageSvg} />
                                            </div>

                                            <div className="mt-4 grid min-w-0 gap-2 sm:grid-cols-2">
                                                {display.markingSchemeType === "MAINS_NUMERICAL" || display.markingSchemeType === "ADV_NAT" ? (
                                                    <div className="rounded border p-3 text-sm" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                                                        Correct answer: <span className="font-medium">{formatAnswer(display.correctAnswer)}</span>
                                                    </div>
                                                ) : (
                                                    display.options.map((o) => {
                                                        const optionImageUrls = o.imageUrl ? splitUrlList(o.imageUrl) : [];
                                                        const correct = isCorrectOption(display.markingSchemeType, display.correctAnswer, o.key);

                                                        return (
                                                            <div
                                                                key={o.key}
                                                                className={`min-w-0 rounded-lg border p-3 ${correct ? "ring-1 ring-emerald-500" : ""}`}
                                                                style={{ borderColor: "var(--border)", background: "var(--card)" }}
                                                            >
                                                                <div className="flex items-start gap-3">
                                                                    <div className="text-xs font-mono opacity-70">{o.key}.</div>
                                                                    <div className="min-w-0 flex-1 text-sm leading-relaxed">
                                                                        {o.text || o.imageSvg ? <OptionContent text={o.text} imageSvg={o.imageSvg} /> : null}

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
                                                                    {correct ? (
                                                                        <div className="text-xs text-tone-success font-medium shrink-0">Correct</div>
                                                                    ) : null}
                                                                </div>
                                                            </div>
                                                        );
                                                    })
                                                )}
                                            </div>
                                        </>
                                    ) : null}

                                    {isEditing && mode === "edit" ? (
                                        <div
                                            className="mt-4 rounded-xl border p-3 sm:p-4"
                                            style={{ borderColor: "rgba(59, 130, 246, 0.45)", background: "var(--muted)" }}
                                            onKeyDown={(e) => {
                                                if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
                                                    e.preventDefault();
                                                    void saveEdit();
                                                }
                                            }}
                                        >
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div>
                                                    <div className="text-sm font-semibold">Edit Q{q.index} (JSON &amp; SVG)</div>
                                                    <div className="text-[11px] opacity-70">
                                                        Edit fields &amp; inline &lt;svg&gt; diagrams or switch to JSON / Code. Saved changes render on save; toggle Live render to preview in real time (Ctrl/Cmd+S to save).
                                                    </div>
                                                </div>

                                                <div className="flex flex-wrap items-center gap-2">
                                                    <div className="inline-flex rounded-full border p-0.5" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                                                        <button
                                                            type="button"
                                                            className="inline-flex items-center justify-center h-7 rounded-full px-3 text-xs font-medium ui-click"
                                                            style={{
                                                                border: "1px solid transparent",
                                                                background: editUiMode === "form" ? "linear-gradient(135deg, rgba(37,99,235,0.95), rgba(14,165,233,0.9))" : "transparent",
                                                                color: editUiMode === "form" ? "#e0f2fe" : "inherit",
                                                            }}
                                                            onClick={() => setEditUiMode("form")}
                                                            disabled={loadingEdit || savingEdit}
                                                        >
                                                            SVG &amp; Fields
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="inline-flex items-center justify-center h-7 rounded-full px-3 text-xs font-medium ui-click"
                                                            style={{
                                                                border: "1px solid transparent",
                                                                background: editUiMode === "json" ? "linear-gradient(135deg, rgba(37,99,235,0.95), rgba(14,165,233,0.9))" : "transparent",
                                                                color: editUiMode === "json" ? "#e0f2fe" : "inherit",
                                                            }}
                                                            onClick={() => setEditUiMode("json")}
                                                            disabled={loadingEdit || savingEdit}
                                                        >
                                                            JSON / Code
                                                        </button>
                                                    </div>

                                                    <button
                                                        type="button"
                                                        className="inline-flex h-8 items-center rounded-full border px-2.5 text-[11px] font-medium ui-click"
                                                        style={livePreview
                                                            ? {
                                                                borderColor: "rgba(59, 130, 246, 0.55)",
                                                                background: "rgba(37, 99, 235, 0.16)",
                                                                color: "inherit",
                                                            }
                                                            : { borderColor: "var(--border)", background: "var(--card)" }}
                                                        onClick={() => setLivePreview((v) => !v)}
                                                    >
                                                        Live render: {livePreview ? "On" : "Off"}
                                                    </button>
                                                </div>
                                            </div>

                                            {livePreview && editPayload && editScheme ? (
                                                <div
                                                    className="mt-3 rounded-xl border p-3 sm:p-4"
                                                    style={{ borderColor: "rgba(59, 130, 246, 0.45)", background: "var(--card)" }}
                                                >
                                                    <div className="mb-2 flex items-center justify-between gap-2 text-[11px] opacity-75">
                                                        <span className="font-semibold">Real-time preview</span>
                                                        <span>Updates as you edit</span>
                                                    </div>
                                                    <div className="text-base leading-relaxed">
                                                        <QuestionContent text={display.questionText} imageUrls={display.imageUrls} imageSvg={display.imageSvg} />
                                                    </div>
                                                    <div className="mt-3 grid min-w-0 gap-2 sm:grid-cols-2">
                                                        {display.markingSchemeType === "MAINS_NUMERICAL" || display.markingSchemeType === "ADV_NAT" ? (
                                                            <div className="rounded border p-3 text-sm" style={{ borderColor: "var(--border)", background: "var(--muted)" }}>
                                                                Correct answer: <span className="font-medium">{formatAnswer(display.correctAnswer)}</span>
                                                            </div>
                                                        ) : (
                                                            display.options.map((o) => {
                                                                const optionImageUrls = o.imageUrl ? splitUrlList(o.imageUrl) : [];
                                                                const correct = isCorrectOption(display.markingSchemeType, display.correctAnswer, o.key);
                                                                return (
                                                                    <div
                                                                        key={`preview-${o.key}`}
                                                                        className={`min-w-0 rounded-lg border p-3 ${correct ? "ring-1 ring-emerald-500" : ""}`}
                                                                        style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                                                    >
                                                                        <div className="flex items-start gap-3">
                                                                            <div className="text-xs font-mono opacity-70">{o.key}.</div>
                                                                            <div className="min-w-0 flex-1 text-sm leading-relaxed">
                                                                                {o.text || o.imageSvg ? <OptionContent text={o.text} imageSvg={o.imageSvg} /> : null}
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
                                                                            {correct ? (
                                                                                <div className="text-xs text-tone-success font-medium shrink-0">Correct</div>
                                                                            ) : null}
                                                                        </div>
                                                                    </div>
                                                                );
                                                            })
                                                        )}
                                                    </div>
                                                </div>
                                            ) : null}

                                            {editUiMode === "json" ? (
                                                <div className="mt-3 grid gap-2.5">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <button
                                                            type="button"
                                                            className="inline-flex h-8 items-center rounded-full border px-3 text-xs font-medium ui-click"
                                                            style={{ borderColor: "var(--border)", background: "var(--card)" }}
                                                            onClick={() => void pasteEditJson()}
                                                            disabled={loadingEdit || savingEdit}
                                                        >
                                                            Paste JSON
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="inline-flex h-8 items-center rounded-full border px-3 text-xs ui-click"
                                                            style={{ borderColor: "var(--border)", background: "var(--card)" }}
                                                            onClick={formatEditJson}
                                                            disabled={loadingEdit || savingEdit || !editRaw.trim()}
                                                        >
                                                            Format JSON
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="inline-flex h-8 items-center rounded-full border px-3 text-xs ui-click"
                                                            style={{ borderColor: "var(--border)", background: "var(--card)" }}
                                                            onClick={() => void copyEditJson()}
                                                            disabled={loadingEdit || savingEdit || !editRaw.trim()}
                                                        >
                                                            Copy JSON
                                                        </button>
                                                        <span className="ml-auto text-[11px] opacity-75">
                                                            {loadingEdit
                                                                ? "Loading…"
                                                                : parsedEditRaw
                                                                    ? "✓ Valid JSON"
                                                                    : "Invalid JSON syntax"}
                                                        </span>
                                                    </div>

                                                    <SvgQuickInjectBar
                                                        rawJson={editRaw}
                                                        onUpdateJson={setEditRaw}
                                                        onStatus={(msg, err) => {
                                                            setEditSuccess(msg);
                                                            setEditError(err);
                                                        }}
                                                        showOptions={!isNumericalEditQuestion}
                                                        disabled={loadingEdit || savingEdit}
                                                        questionSvg={typeof editPayload?.imageSvg === "string" ? editPayload.imageSvg : null}
                                                        optionSvgs={optionSvgMap}
                                                    />

                                                    <textarea
                                                        className="w-full min-h-[280px] resize-y rounded-xl border px-3 py-2.5 font-mono text-xs leading-5 ui-field"
                                                        style={{ borderColor: "rgba(56,189,248,.45)", background: "#0b1220", color: "#e2e8f0" }}
                                                        value={editRaw}
                                                        onChange={(e) => setEditRaw(e.target.value)}
                                                        disabled={loadingEdit || savingEdit}
                                                        spellCheck={false}
                                                        placeholder={loadingEdit ? "Loading question JSON..." : "Paste question JSON here"}
                                                    />
                                                </div>
                                            ) : loadingEdit ? (
                                                <div
                                                    className="mt-3 rounded-xl border p-4 text-center text-xs opacity-75"
                                                    style={{ borderColor: "var(--border)", background: "var(--card)" }}
                                                >
                                                    Loading question fields &amp; SVG…
                                                </div>
                                            ) : editPayload ? (
                                                <div className="mt-3 grid gap-3">
                                                    <div className="grid min-w-0 gap-2 sm:grid-cols-3">
                                                        <label className="block">
                                                            <div className="text-xs opacity-70">Topic</div>
                                                            <input
                                                                className="mt-1 w-full rounded-lg border px-2.5 py-1.5 bg-transparent ui-field text-sm"
                                                                style={{ borderColor: "var(--border)", background: "var(--card)" }}
                                                                value={typeof editPayload.topicName === "string" ? editPayload.topicName : ""}
                                                                onChange={(e) => updateEditPayload((payload) => { payload.topicName = e.target.value; })}
                                                                disabled={loadingEdit || savingEdit}
                                                            />
                                                        </label>
                                                        <label className="block">
                                                            <div className="text-xs opacity-70">Marking scheme</div>
                                                            <select
                                                                className="mt-1 w-full rounded-lg border px-2.5 py-1.5 bg-transparent ui-field text-sm"
                                                                style={{ borderColor: "var(--border)", background: "var(--card)" }}
                                                                value={typeof editPayload.markingSchemeType === "string" ? editPayload.markingSchemeType : "MAINS_SINGLE"}
                                                                onChange={(e) => updateEditPayload((payload) => { payload.markingSchemeType = e.target.value; })}
                                                                disabled={loadingEdit || savingEdit}
                                                            >
                                                                <option value="MAINS_SINGLE">MAINS_SINGLE</option>
                                                                <option value="MAINS_NUMERICAL">MAINS_NUMERICAL</option>
                                                                <option value="ADV_MULTI_CORRECT">ADV_MULTI_CORRECT</option>
                                                                <option value="ADV_NAT">ADV_NAT</option>
                                                            </select>
                                                        </label>
                                                        <label className="block">
                                                            <div className="text-xs opacity-70">Correct answer</div>
                                                            <input
                                                                className="mt-1 w-full rounded-lg border px-2.5 py-1.5 bg-transparent ui-field text-sm"
                                                                style={{ borderColor: "var(--border)", background: "var(--card)" }}
                                                                value={Array.isArray(editPayload.correctAnswer)
                                                                    ? editPayload.correctAnswer.map(String).join(", ")
                                                                    : editPayload.correctAnswer == null
                                                                        ? ""
                                                                        : String(editPayload.correctAnswer)}
                                                                onChange={(e) => {
                                                                    const raw = e.target.value;
                                                                    updateEditPayload((payload) => {
                                                                        const scheme = String(payload.markingSchemeType ?? "");
                                                                        if (scheme === "ADV_MULTI_CORRECT") {
                                                                            payload.correctAnswer = raw
                                                                                .split(",")
                                                                                .map((v) => v.trim())
                                                                                .filter(Boolean)
                                                                                .map((v) => v.toUpperCase());
                                                                            return;
                                                                        }
                                                                        payload.correctAnswer = raw.trim();
                                                                    });
                                                                }}
                                                                placeholder={String(editPayload.markingSchemeType) === "ADV_MULTI_CORRECT" ? "A, C" : "e.g. B or 42"}
                                                                disabled={loadingEdit || savingEdit}
                                                            />
                                                        </label>
                                                    </div>

                                                    <div className="rounded-xl border p-3" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                                            <div className="text-xs font-medium">Question (LaTeX &amp; SVG)</div>
                                                            <button
                                                                type="button"
                                                                className="inline-flex h-7 items-center rounded-full border px-2.5 text-[11px] font-medium ui-click"
                                                                style={renderQuestionPreview
                                                                    ? {
                                                                        borderColor: "rgba(59, 130, 246, 0.55)",
                                                                        background: "rgba(37, 99, 235, 0.16)",
                                                                        color: "inherit",
                                                                    }
                                                                    : { borderColor: "var(--border)", background: "var(--muted)" }}
                                                                onClick={() => setRenderQuestionPreview((v) => !v)}
                                                            >
                                                                Render question: {renderQuestionPreview ? "On" : "Off"}
                                                            </button>
                                                        </div>

                                                        <label className="mt-2 block">
                                                            <div className="text-xs opacity-70">Question text (supports LaTeX)</div>
                                                            <textarea
                                                                className="mt-1 w-full min-w-0 min-h-[104px] resize-y rounded-lg border px-2.5 py-2 bg-transparent ui-field text-sm"
                                                                style={{ borderColor: "var(--border)", background: "var(--background)", color: "var(--foreground)" }}
                                                                value={typeof editPayload.questionText === "string" ? editPayload.questionText : ""}
                                                                onChange={(e) => updateEditPayload((payload) => { payload.questionText = e.target.value; })}
                                                                disabled={loadingEdit || savingEdit}
                                                            />
                                                        </label>

                                                        <div className="mt-3 rounded-lg border p-2.5" style={{ borderColor: "var(--border)", background: "var(--muted)" }}>
                                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                                <div className="text-xs font-medium">
                                                                    Question SVG (<code className="text-[11px]">imageSvg</code>)
                                                                    {typeof editPayload.imageSvg === "string" && editPayload.imageSvg.trim() ? (
                                                                        <span className="ml-2 opacity-70">{formatSvgByteSize(editPayload.imageSvg)} / 250 KB</span>
                                                                    ) : null}
                                                                </div>
                                                                <div className="flex items-center gap-1.5">
                                                                    <button
                                                                        type="button"
                                                                        className="inline-flex h-7 items-center rounded-full border px-2.5 text-[11px] ui-click"
                                                                        style={{ borderColor: "var(--border)", background: "var(--card)" }}
                                                                        onClick={() => void pasteSvgToField("question")}
                                                                        disabled={loadingEdit || savingEdit}
                                                                    >
                                                                        Paste SVG
                                                                    </button>
                                                                    {typeof editPayload.imageSvg === "string" && editPayload.imageSvg.trim() ? (
                                                                        <button
                                                                            type="button"
                                                                            className="inline-flex h-7 items-center rounded-full border px-2.5 text-[11px] ui-click"
                                                                            style={{ borderColor: "rgba(239,68,68,0.45)", background: "transparent" }}
                                                                            onClick={() => updateEditPayload((payload) => { payload.imageSvg = null; })}
                                                                            disabled={loadingEdit || savingEdit}
                                                                        >
                                                                            Clear SVG
                                                                        </button>
                                                                    ) : null}
                                                                </div>
                                                            </div>
                                                            <textarea
                                                                className="mt-2 w-full min-w-0 min-h-[120px] resize-y rounded-lg border px-2.5 py-2 font-mono text-xs ui-field"
                                                                style={{ borderColor: "var(--border)", background: "var(--background)", color: "var(--foreground)" }}
                                                                value={typeof editPayload.imageSvg === "string" ? editPayload.imageSvg : ""}
                                                                onChange={(e) => {
                                                                    const extracted = extractSvgMarkup(e.target.value);
                                                                    updateEditPayload((payload) => { payload.imageSvg = extracted || null; });
                                                                }}
                                                                disabled={loadingEdit || savingEdit}
                                                                placeholder="Paste one self-contained <svg>...</svg> diagram here (up to 250 KB)"
                                                                spellCheck={false}
                                                            />
                                                            {editLegacyQuestionUrls.length > 0 ? (
                                                                <div className="mt-2.5 rounded-lg border p-2.5 text-xs" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                                                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                                                        <span className="opacity-75">
                                                                            Legacy image{editLegacyQuestionUrls.length === 1 ? "" : "s"} from older paper ({editLegacyQuestionUrls.length}) — image upload is closed
                                                                        </span>
                                                                        <button
                                                                            type="button"
                                                                            className="inline-flex h-7 items-center rounded-full border px-2.5 text-[11px] ui-click"
                                                                            style={{ borderColor: "rgba(239,68,68,0.45)", background: "var(--muted)" }}
                                                                            onClick={() => updateEditPayload((payload) => { payload.imageUrls = []; })}
                                                                            disabled={loadingEdit || savingEdit}
                                                                        >
                                                                            Remove legacy image{editLegacyQuestionUrls.length === 1 ? "" : "s"}
                                                                        </button>
                                                                    </div>
                                                                </div>
                                                            ) : null}
                                                        </div>

                                                        {renderQuestionPreview ? (
                                                            <div className="mt-2.5 rounded-lg border p-3" style={{ borderColor: "rgba(59, 130, 246, 0.35)", background: "var(--muted)" }}>
                                                                <div className="mb-1.5 text-[11px] font-medium opacity-70">Question real-time preview</div>
                                                                <QuestionContent
                                                                    text={typeof editPayload.questionText === "string" ? editPayload.questionText : ""}
                                                                    imageUrls={editLegacyQuestionUrls}
                                                                    imageSvg={typeof editPayload.imageSvg === "string" ? editPayload.imageSvg : null}
                                                                />
                                                            </div>
                                                        ) : null}
                                                    </div>

                                                    {!isNumericalEditQuestion ? (() => {
                                                        const optionKeys = ["A", "B", "C", "D"] as const;
                                                        const allOptionsRendered = optionKeys.every((k) => renderOptionPreview[k]);
                                                        return (
                                                            <div className="grid min-w-0 gap-2">
                                                                <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                                                                    <div className="text-xs font-medium opacity-85">Options (A–D)</div>
                                                                    <button
                                                                        type="button"
                                                                        className="inline-flex h-7 items-center rounded-full border px-2.5 text-[11px] font-medium ui-click"
                                                                        style={allOptionsRendered
                                                                            ? {
                                                                                borderColor: "rgba(59, 130, 246, 0.55)",
                                                                                background: "rgba(37, 99, 235, 0.16)",
                                                                                color: "inherit",
                                                                            }
                                                                            : { borderColor: "var(--border)", background: "var(--card)" }}
                                                                        onClick={() => {
                                                                            const next = !allOptionsRendered;
                                                                            setRenderOptionPreview({ A: next, B: next, C: next, D: next });
                                                                        }}
                                                                    >
                                                                        Render all options: {allOptionsRendered ? "On" : "Off"}
                                                                    </button>
                                                                </div>
                                                                <div className="grid min-w-0 grid-cols-1 gap-2 md:grid-cols-2">
                                                                    {optionKeys.map((key) => {
                                                                        const option = editOptions.find((opt) => opt.key === key) ?? { key, text: "", imageUrl: null, imageSvg: null };
                                                                        const legacyOptionUrls = option.imageUrl ? splitUrlList(option.imageUrl) : [];
                                                                        const optionRendered = renderOptionPreview[key];
                                                                        const optionIsCorrect = editScheme
                                                                            ? isCorrectOption(editScheme, editPayload.correctAnswer, key)
                                                                            : false;
                                                                        return (
                                                                            <div key={`option-editor-${key}`} className="min-w-0 rounded-xl border p-2.5" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                                                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                                                    <div className="text-xs font-medium">Option {key}</div>
                                                                                    <div className="flex items-center gap-1">
                                                                                        <button
                                                                                            type="button"
                                                                                            className="inline-flex h-6 items-center rounded-full border px-2 text-[10px] font-medium ui-click"
                                                                                            style={optionRendered
                                                                                                ? {
                                                                                                    borderColor: "rgba(59, 130, 246, 0.55)",
                                                                                                    background: "rgba(37, 99, 235, 0.16)",
                                                                                                    color: "inherit",
                                                                                                }
                                                                                                : { borderColor: "var(--border)", background: "var(--muted)" }}
                                                                                            onClick={() => setRenderOptionPreview((prev) => ({ ...prev, [key]: !prev[key] }))}
                                                                                        >
                                                                                            {optionRendered ? "Rendering" : "Render"}
                                                                                        </button>
                                                                                        <button
                                                                                            type="button"
                                                                                            className="inline-flex h-6 items-center rounded-full border px-2 text-[10px] ui-click"
                                                                                            style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                                                                            onClick={() => void pasteSvgToField(key)}
                                                                                            disabled={loadingEdit || savingEdit}
                                                                                        >
                                                                                            Paste SVG
                                                                                        </button>
                                                                                        {option.imageSvg ? (
                                                                                            <button
                                                                                                type="button"
                                                                                                className="inline-flex h-6 items-center rounded-full border px-2 text-[10px] ui-click"
                                                                                                style={{ borderColor: "rgba(239,68,68,0.45)", background: "transparent" }}
                                                                                                onClick={() => updateEditOptionField(key, { imageSvg: null })}
                                                                                                disabled={loadingEdit || savingEdit}
                                                                                            >
                                                                                                Clear SVG
                                                                                            </button>
                                                                                        ) : null}
                                                                                    </div>
                                                                                </div>
                                                                                <textarea
                                                                                    className="mt-1.5 w-full min-w-0 min-h-[44px] resize-y rounded-lg border px-2 py-1.5 bg-transparent ui-field text-sm"
                                                                                    style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                                                                    value={option.text}
                                                                                    onChange={(e) => updateEditOptionField(key, { text: e.target.value })}
                                                                                    disabled={loadingEdit || savingEdit}
                                                                                    placeholder={`Option ${key} text`}
                                                                                />
                                                                                <textarea
                                                                                    className="mt-1.5 w-full min-w-0 min-h-[76px] resize-y rounded-lg border px-2 py-1.5 font-mono text-[11px] ui-field"
                                                                                    style={{ borderColor: "var(--border)", background: "var(--background)", color: "var(--foreground)" }}
                                                                                    value={option.imageSvg ?? ""}
                                                                                    onChange={(e) => {
                                                                                        const extracted = extractSvgMarkup(e.target.value);
                                                                                        updateEditOptionField(key, { imageSvg: extracted || null });
                                                                                    }}
                                                                                    disabled={loadingEdit || savingEdit}
                                                                                    placeholder={`Option ${key} SVG (<svg>...</svg>)`}
                                                                                    spellCheck={false}
                                                                                />
                                                                                {legacyOptionUrls.length > 0 ? (
                                                                                    <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg border px-2 py-1 text-[11px]" style={{ borderColor: "var(--border)", background: "var(--muted)" }}>
                                                                                        <span className="opacity-70">Legacy option image attached</span>
                                                                                        <button
                                                                                            type="button"
                                                                                            className="underline opacity-85"
                                                                                            onClick={() => updateEditOptionField(key, { imageUrl: null })}
                                                                                            disabled={loadingEdit || savingEdit}
                                                                                        >
                                                                                            Remove
                                                                                        </button>
                                                                                    </div>
                                                                                ) : null}
                                                                                {optionRendered ? (
                                                                                    <div
                                                                                        className={`mt-2 min-w-0 rounded-lg border p-2.5 text-sm leading-relaxed ${optionIsCorrect ? "ring-1 ring-emerald-500" : ""}`}
                                                                                        style={{ borderColor: "rgba(59, 130, 246, 0.35)", background: "var(--muted)" }}
                                                                                    >
                                                                                        <div className="mb-1 flex items-center justify-between gap-2 text-[10px]">
                                                                                            <span className="opacity-70">Option {key} real-time preview</span>
                                                                                            {optionIsCorrect ? <span className="font-medium text-tone-success">Correct</span> : null}
                                                                                        </div>
                                                                                        {option.text || option.imageSvg ? (
                                                                                            <OptionContent text={option.text} imageSvg={option.imageSvg} />
                                                                                        ) : null}
                                                                                        {legacyOptionUrls.length ? (
                                                                                            <MediaImageGroup
                                                                                                imageUrls={legacyOptionUrls}
                                                                                                altBase={`Option ${key}`}
                                                                                                variant="option"
                                                                                                maxImageHeight={320}
                                                                                                className="mt-2"
                                                                                            />
                                                                                        ) : null}
                                                                                        {!option.text && !option.imageSvg && !legacyOptionUrls.length ? (
                                                                                            <div className="text-xs opacity-60">Empty option</div>
                                                                                        ) : null}
                                                                                    </div>
                                                                                ) : null}
                                                                            </div>
                                                                        );
                                                                    })}
                                                                </div>
                                                            </div>
                                                        );
                                                    })() : null}
                                                </div>
                                            ) : (
                                                <div className="mt-3 rounded border p-3 text-sm text-tone-danger" style={{ borderColor: "var(--danger-border)", background: "var(--danger-bg)" }}>
                                                    SVG &amp; Fields view is unavailable because JSON is invalid. Switch to JSON / Code and fix syntax first.
                                                </div>
                                            )}

                                            {editError ? (
                                                <div className="mt-2 text-sm text-tone-danger">{editError}</div>
                                            ) : null}
                                            {editSuccess ? (
                                                <div className="mt-2 text-sm text-tone-success">{editSuccess}</div>
                                            ) : null}

                                            <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
                                                <button
                                                    type="button"
                                                    className="inline-flex items-center justify-center h-9 rounded-full border px-3.5 text-xs whitespace-nowrap ui-click"
                                                    style={{ borderColor: "var(--border)", background: "var(--card)" }}
                                                    onClick={() => {
                                                        setEditOpenForQuestionId(null);
                                                        setEditError(null);
                                                        setEditSuccess(null);
                                                        setEditRaw("");
                                                        setEditUiMode("form");
                                                        resetEditorPreviewState();
                                                    }}
                                                    disabled={savingEdit}
                                                >
                                                    Cancel
                                                </button>
                                                <button
                                                    type="button"
                                                    className="inline-flex items-center justify-center h-9 rounded-full border px-4 text-xs font-semibold whitespace-nowrap ui-click"
                                                    style={{
                                                        borderColor: "rgba(59, 130, 246, 0.55)",
                                                        background: "linear-gradient(135deg, rgba(37,99,235,0.95), rgba(14,165,233,0.9))",
                                                        color: "#e0f2fe",
                                                    }}
                                                    onClick={() => void saveEdit()}
                                                    disabled={loadingEdit || savingEdit || !editRaw.trim()}
                                                >
                                                    {savingEdit ? "Saving..." : "Save changes"}
                                                </button>
                                            </div>
                                        </div>
                                    ) : null}
                                </div>
                            );
                        })}
                    </div>
                </main>

                {issueQuestion ? (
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
                            <div className="text-base font-semibold">Report issue for Q{issueQuestion.index}</div>
                            <div className="mt-1 text-sm opacity-70">
                                {issueQuestion.subjectName} · {issueQuestion.topicName}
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
                                    <option value="">Select...</option>
                                    <option value="Wrong answer">Wrong answer</option>
                                    <option value="Wrong question statement">Wrong question statement</option>
                                    <option value="Typo / formatting">Typo / formatting</option>
                                    <option value="Diagram / SVG issue">Diagram / SVG issue</option>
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
                                    placeholder="Add any extra context"
                                    disabled={sendingIssue}
                                />
                            </label>

                            {issueError ? (
                                <div className="mt-3 text-sm text-tone-danger">{issueError}</div>
                            ) : null}

                            <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                                <button
                                    type="button"
                                    className="inline-flex items-center justify-center h-9 rounded-full border px-3 text-xs whitespace-nowrap ui-click"
                                    style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                    onClick={() => setIssueOpenForQuestionId(null)}
                                    disabled={sendingIssue}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    className="inline-flex items-center justify-center h-9 rounded-full border px-3 text-xs font-medium whitespace-nowrap ui-click"
                                    style={{
                                        borderColor: "rgba(59, 130, 246, 0.55)",
                                        background: "linear-gradient(135deg, rgba(37,99,235,0.95), rgba(14,165,233,0.9))",
                                        color: "#e0f2fe",
                                    }}
                                    onClick={() => void submitIssue()}
                                    disabled={sendingIssue || issue.trim().length === 0}
                                >
                                    {sendingIssue ? "Submitting..." : "Submit"}
                                </button>
                            </div>
                        </div>
                    </div>
                ) : null}
            </div>

            <PaperJsonEditor endpoint={`/api/admin/tests/${testId}`} open={paperJsonOpen} readOnly={mode === "view"} onClose={() => setPaperJsonOpen(false)} onSaved={() => window.location.reload()} />
        </MathJaxContext>
    );
}
