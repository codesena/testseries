"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { OptionContent, QuestionContent } from "@/components/common/MathText";

type MainSubject = { id: number; name: string };
type AdvancedSection = { subject: "PHYSICS" | "CHEMISTRY" | "MATHEMATICS"; subjectName: string; sectionCode: string; title: string };
const mainMarkingSchemes = [
    { value: "MAINS_SINGLE", label: "Single correct" },
    { value: "MAINS_NUMERICAL", label: "Numerical answer" },
    { value: "ADV_MULTI_CORRECT", label: "Multiple correct" },
    { value: "ADV_NAT", label: "Advanced numerical answer" },
] as const;

export function AddQuestionJsonButton({
    paperType,
    paperId,
    subjects = [],
    sections = [],
}: {
    paperType: "main" | "advanced";
    paperId: string;
    subjects?: MainSubject[];
    sections?: AdvancedSection[];
}) {
    const [open, setOpen] = useState(false);
    const [subjectId, setSubjectId] = useState(String(subjects[0]?.id ?? ""));
    const [sectionIndex, setSectionIndex] = useState("0");
    const [raw, setRaw] = useState(paperType === "main" ? mainTemplate(subjects[0]?.id) : advancedTemplate);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const preview = parseQuestionPreview(raw);

    function changeSubject(nextSubjectId: string) {
        setSubjectId(nextSubjectId);
        updateQuestionField("subjectId", Number(nextSubjectId));
    }

    function updateQuestionField(field: string, value: unknown) {
        setRaw((current) => {
            try {
                const parsed = JSON.parse(current) as unknown;
                if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return current;
                return JSON.stringify({ ...(parsed as Record<string, unknown>), [field]: value }, null, 2);
            } catch {
                return current;
            }
        });
    }

    async function addQuestion() {
        if (saving) return;
        let question: Record<string, unknown>;
        try {
            const parsed = JSON.parse(raw) as unknown;
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Enter one question as a JSON object.");
            question = parsed as Record<string, unknown>;
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "The question JSON is invalid.");
            return;
        }

        const selectedSection = sections[Number(sectionIndex)];
        const payload = paperType === "main"
            ? { ...question, subjectId: Number(subjectId) }
            : { subject: selectedSection?.subject, sectionCode: selectedSection?.sectionCode, question };

        setSaving(true);
        setError(null);
        try {
            const endpoint = paperType === "main"
                ? `/api/admin/tests/${paperId}/questions`
                : `/api/v2/admin/exams/${paperId}/questions`;
            const response = await fetch(endpoint, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify(payload),
            });
            const result = await response.json().catch(() => ({})) as { error?: string; details?: unknown };
            if (!response.ok) {
                const details = result.details && typeof result.details === "object"
                    ? JSON.stringify(result.details)
                    : "";
                throw new Error([result.error ?? `Could not add question (${response.status})`, details].filter(Boolean).join(" "));
            }
            window.location.reload();
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Failed to add question.");
            setSaving(false);
        }
    }

    return (
        <>
            <button
                type="button"
                onClick={() => { setError(null); setOpen(true); }}
                disabled={paperType === "main" ? subjects.length === 0 : sections.length === 0}
                className="inline-flex h-8 items-center justify-center rounded-full border px-3 text-[11px] sm:text-xs whitespace-nowrap ui-click disabled:opacity-50"
                style={{ borderColor: "var(--border)", background: "var(--muted)" }}
            >
                Add question
            </button>

            {open && typeof document !== "undefined" ? createPortal(
                <div
                    className="fixed inset-0 z-[120] grid place-items-center overflow-y-auto bg-black/65 p-3"
                    style={{ height: "100dvh" }}
                    role="presentation"
                    onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setOpen(false); }}
                >
                    <section role="dialog" aria-modal="true" aria-labelledby="add-question-title" className="max-h-[calc(100dvh-1.5rem)] w-full max-w-3xl overflow-y-auto rounded-2xl border p-4 shadow-2xl" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                        <div className="flex items-center justify-between gap-3">
                            <div>
                                <h2 id="add-question-title" className="text-base font-semibold">Add one question</h2>
                                <p className="mt-1 text-xs opacity-70">Paste a single question object. Put SVG markup in imageSvg on the question or an option; markingSchemeName is the scoring scheme name.</p>
                            </div>
                            <button type="button" disabled={saving} onClick={() => setOpen(false)} className="rounded-full border px-3 py-1.5 text-xs ui-click disabled:opacity-50" style={{ borderColor: "var(--border)" }}>Close</button>
                        </div>

                        {paperType === "main" ? (
                            <div className="mt-3 grid max-w-2xl gap-3 sm:grid-cols-2">
                                <label className="block text-xs">
                                    <span className="opacity-70">Subject</span>
                                    <select value={subjectId} onChange={(event) => changeSubject(event.target.value)} className="mt-1 h-9 w-full rounded-lg border px-2 text-sm" style={{ borderColor: "var(--border)", background: "var(--background)", color: "var(--foreground)" }}>
                                        {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
                                    </select>
                                </label>
                                <label className="block text-xs">
                                    <span className="opacity-70">Marking scheme type</span>
                                    <select
                                        value={mainMarkingSchemes.some((scheme) => scheme.value === preview?.markingScheme) ? preview?.markingScheme : "MAINS_SINGLE"}
                                        onChange={(event) => updateQuestionField("markingSchemeType", event.target.value)}
                                        className="mt-1 h-9 w-full rounded-lg border px-2 text-sm"
                                        style={{ borderColor: "var(--border)", background: "var(--background)", color: "var(--foreground)" }}
                                    >
                                        {mainMarkingSchemes.map((scheme) => <option key={scheme.value} value={scheme.value}>{scheme.label}</option>)}
                                    </select>
                                </label>
                            </div>
                        ) : (
                            <label className="mt-3 block max-w-sm text-xs">
                                <span className="opacity-70">Add to section</span>
                                <select value={sectionIndex} onChange={(event) => setSectionIndex(event.target.value)} className="mt-1 h-9 w-full rounded-lg border px-2 text-sm" style={{ borderColor: "var(--border)", background: "var(--background)", color: "var(--foreground)" }}>
                                    {sections.map((section, index) => <option key={`${section.subject}-${section.sectionCode}`} value={index}>{section.subjectName} · {section.title}</option>)}
                                </select>
                            </label>
                        )}

                        <textarea
                            value={raw}
                            onChange={(event) => setRaw(event.target.value)}
                            spellCheck={false}
                            aria-label="Question JSON"
                            className="mt-3 min-h-[22rem] w-full rounded-xl border p-3 font-mono text-xs leading-relaxed"
                            style={{ borderColor: "var(--border)", background: "var(--background)", color: "var(--foreground)" }}
                        />
                        {preview ? (
                            <div className="mt-3 rounded-xl border p-3" style={{ borderColor: "var(--border)", background: "var(--muted)" }}>
                                <div className="text-xs font-medium">Preview</div>
                                <div className="mt-1 text-[11px] opacity-70">Marking scheme: {preview.markingScheme || "not set"}</div>
                                <QuestionContent text={preview.questionText} imageUrls={preview.questionImageUrls} imageSvg={preview.questionImageSvg} className="mt-2 text-sm" />
                                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                                    {preview.options.map((option) => (
                                        <div key={option.key} className="rounded-lg border p-2 text-sm" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                                            <span className="mr-1 opacity-65">{option.key}.</span>
                                            <OptionContent text={option.text} imageUrls={option.imageUrls} imageSvg={option.imageSvg} />
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ) : null}
                        {error ? <p className="mt-2 text-xs text-red-500" role="alert">{error}</p> : null}
                        <div className="mt-3 flex justify-end gap-2">
                            <button type="button" disabled={saving} onClick={() => setOpen(false)} className="h-9 rounded-full border px-4 text-xs ui-click disabled:opacity-50" style={{ borderColor: "var(--border)" }}>Cancel</button>
                            <button type="button" disabled={saving} onClick={() => void addQuestion()} className="h-9 rounded-full border px-4 text-xs font-medium ui-click disabled:opacity-50" style={{ borderColor: "rgba(59,130,246,.55)", background: "linear-gradient(135deg, rgba(37,99,235,.95), rgba(14,165,233,.9))", color: "#e0f2fe" }}>{saving ? "Adding…" : "Add question"}</button>
                        </div>
                    </section>
                </div>,
                document.body,
            ) : null}
        </>
    );
}

function parseQuestionPreview(raw: string) {
    try {
        const question = JSON.parse(raw) as Record<string, unknown>;
        if (!question || typeof question !== "object" || Array.isArray(question)) return null;
        const questionAssets = question.stemAssets && typeof question.stemAssets === "object" && !Array.isArray(question.stemAssets)
            ? question.stemAssets as Record<string, unknown>
            : {};
        const rawOptions = Array.isArray(question.options)
            ? question.options
            : question.options && typeof question.options === "object"
                ? Object.entries(question.options as Record<string, unknown>).map(([key, option]) => typeof option === "string" ? { key, text: option } : { key, ...(option as object) })
                : [];
        const options = rawOptions.flatMap((value, index) => {
            if (!value || typeof value !== "object" || Array.isArray(value)) return [];
            const option = value as Record<string, unknown>;
            const assets = option.assets && typeof option.assets === "object" && !Array.isArray(option.assets)
                ? option.assets as Record<string, unknown>
                : {};
            const urls = asPreviewUrls(option.imageUrls ?? option.imageUrl ?? assets.imageUrls ?? assets.urls);
            const imageSvg = option.imageSvg ?? assets.imageSvg;
            return [{
                key: String(option.key ?? option.optionKey ?? String.fromCharCode(65 + index)),
                text: String(option.text ?? option.labelRich ?? ""),
                imageUrls: urls,
                imageSvg: typeof imageSvg === "string" ? imageSvg : null,
            }];
        });
        const imageSvg = question.imageSvg ?? question.questionImageSvg ?? questionAssets.imageSvg;
        const urls = question.imageUrls ?? question.questionImageUrls ?? questionAssets.imageUrls ?? questionAssets.urls;
        return {
            questionText: String(question.questionText ?? question.stemRich ?? ""),
            questionImageUrls: asPreviewUrls(urls),
            questionImageSvg: typeof imageSvg === "string" ? imageSvg : null,
            options,
            markingScheme: String(question.markingSchemeType ?? question.markingSchemeName ?? ""),
        };
    } catch {
        return null;
    }
}

function asPreviewUrls(value: unknown): string[] {
    if (Array.isArray(value)) return value.map(String).map((url) => url.trim()).filter(Boolean);
    return typeof value === "string" ? value.split(/[\r\n,;]+/).map((url) => url.trim()).filter(Boolean) : [];
}

function mainTemplate(subjectId = 1) {
    return JSON.stringify({
        subjectId,
        topicName: "Topic name",
        questionText: "Question text",
        imageUrls: [],
        imageSvg: null,
        options: [
            { key: "A", text: "Option A", imageSvg: null },
            { key: "B", text: "Option B", imageSvg: null },
            { key: "C", text: "Option C", imageSvg: null },
            { key: "D", text: "Option D", imageSvg: null },
        ],
        correctAnswer: "A",
        markingSchemeType: "MAINS_SINGLE",
        difficultyRank: null,
    }, null, 2);
}

const advancedTemplate = JSON.stringify({
    questionType: "SINGLE_CORRECT",
    stemRich: "Question text",
    imageUrls: [],
    imageSvg: null,
    payload: { correctAnswer: "A" },
    difficultyRank: null,
    markingSchemeName: "V2_MAINS_SINGLE_4N1",
    options: [
        { optionKey: "A", labelRich: "Option A", imageUrls: [], imageSvg: null },
        { optionKey: "B", labelRich: "Option B", imageUrls: [], imageSvg: null },
        { optionKey: "C", labelRich: "Option C", imageUrls: [], imageSvg: null },
        { optionKey: "D", labelRich: "Option D", imageUrls: [], imageSvg: null },
    ],
    matchItems: [],
}, null, 2);
