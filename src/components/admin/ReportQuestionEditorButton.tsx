"use client";

import { useMemo, useState } from "react";
import { OptionContent, QuestionContent } from "@/components/common/MathText";
import { SvgQuickInjectBar } from "@/components/admin/SvgQuickInjectBar";
import { cleanEditableQuestionJson, stripCodeFences } from "@/lib/question-json";

type EditorMode = "standard" | "advanced";

function parsePreview(raw: string) {
    try {
        const parsed = JSON.parse(stripCodeFences(raw)) as Record<string, unknown>;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
        const rawOptions = Array.isArray(parsed.options)
            ? parsed.options
            : parsed.options && typeof parsed.options === "object"
                ? Object.entries(parsed.options as Record<string, unknown>).map(([key, val]) =>
                    typeof val === "string" ? { key, text: val } : { key, ...(val as object) },
                )
                : [];
        const options = rawOptions.flatMap((item, idx) => {
            if (!item || typeof item !== "object" || Array.isArray(item)) return [];
            const row = item as Record<string, unknown>;
            const urls = Array.isArray(row.imageUrls)
                ? row.imageUrls.map(String).filter(Boolean)
                : typeof row.imageUrl === "string" && row.imageUrl.trim()
                    ? [row.imageUrl.trim()]
                    : [];
            return [{
                key: String(row.key ?? row.optionKey ?? String.fromCharCode(65 + idx)),
                text: String(row.text ?? row.labelRich ?? ""),
                imageUrls: urls,
                imageSvg: typeof row.imageSvg === "string" ? row.imageSvg : null,
            }];
        });
        const imageUrls = Array.isArray(parsed.imageUrls)
            ? parsed.imageUrls.map(String).map((u) => u.trim()).filter(Boolean)
            : [];
        return {
            questionText: String(parsed.questionText ?? parsed.stemRich ?? ""),
            imageUrls,
            imageSvg: typeof parsed.imageSvg === "string" ? parsed.imageSvg : null,
            options,
            markingSchemeType: String(parsed.markingSchemeType ?? ""),
        };
    } catch {
        return null;
    }
}

export function ReportQuestionEditorButton({
    questionId,
    questionNumber,
    mode = "standard",
}: {
    questionId: string;
    questionNumber: number;
    mode?: EditorMode;
}) {
    const [open, setOpen] = useState(false);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [value, setValue] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [showPreview, setShowPreview] = useState(true);
    const endpoint = mode === "advanced"
        ? `/api/v2/admin/questions/${questionId}`
        : `/api/admin/questions/${questionId}`;

    const preview = useMemo(() => parsePreview(value), [value]);

    async function openEditor() {
        setOpen(true);
        setLoading(true);
        setError(null);
        setNotice(null);
        try {
            const response = await fetch(endpoint, { cache: "no-store" });
            const result = await response.json().catch(() => null) as { question?: Record<string, unknown>; error?: string } | null;
            if (!response.ok || !result?.question) {
                throw new Error(result?.error || `Could not load question (${response.status}).`);
            }
            const clean = mode === "standard"
                ? cleanEditableQuestionJson(result.question)
                : result.question;
            setValue(JSON.stringify(clean, null, 2));
        } catch (e) {
            setError(e instanceof Error ? e.message : "Could not load question.");
        } finally {
            setLoading(false);
        }
    }

    async function pasteJson() {
        try {
            const clip = await navigator.clipboard.readText();
            const cleaned = stripCodeFences(clip);
            if (!cleaned) {
                setError("Clipboard is empty.");
                return;
            }
            try {
                setValue(JSON.stringify(JSON.parse(cleaned), null, 2));
                setError(null);
                setNotice("Pasted and formatted JSON.");
            } catch {
                setValue(cleaned);
                setNotice(null);
                setError("Pasted text is not valid JSON yet — check syntax.");
            }
        } catch {
            setError("Could not read clipboard. Paste inside the code editor with Ctrl/Cmd+V.");
        }
    }

    async function copyJson() {
        try {
            await navigator.clipboard.writeText(value);
            setError(null);
            setNotice("JSON copied to clipboard.");
        } catch {
            setError("Could not copy JSON.");
        }
    }

    function formatJson() {
        try {
            setValue(JSON.stringify(JSON.parse(stripCodeFences(value)), null, 2));
            setError(null);
            setNotice("JSON formatted.");
        } catch {
            setError("Invalid JSON syntax.");
        }
    }

    async function save() {
        if (saving) return;
        let parsed: unknown;
        try {
            parsed = JSON.parse(stripCodeFences(value));
        } catch {
            setError("The question JSON is not valid. Fix the syntax and try again.");
            return;
        }

        setSaving(true);
        setError(null);
        setNotice(null);
        try {
            const response = await fetch(endpoint, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(parsed),
            });
            const result = await response.json().catch(() => null) as { error?: string } | null;
            if (!response.ok) throw new Error(result?.error || `Could not save question (${response.status}).`);
            window.location.reload();
        } catch (e) {
            setError(e instanceof Error ? e.message : "Could not save question.");
        } finally {
            setSaving(false);
        }
    }

    const optionSvgMap = preview
        ? Object.fromEntries(preview.options.map((opt) => [opt.key, opt.imageSvg])) as Partial<Record<"A" | "B" | "C" | "D", string | null>>
        : {};
    const isNumerical = preview?.markingSchemeType === "MAINS_NUMERICAL" || preview?.markingSchemeType === "ADV_NAT";

    return (
        <>
            <button
                type="button"
                className="report-print-controls print:hidden inline-flex h-8 shrink-0 items-center justify-center rounded-full border px-3 text-xs font-medium whitespace-nowrap ui-click"
                style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                onClick={() => void openEditor()}
            >
                Edit question
            </button>
            {open ? (
                <div
                    className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto p-3 sm:p-5"
                    style={{ background: "rgba(0,0,0,0.62)" }}
                    role="dialog"
                    aria-modal="true"
                    aria-label={`Edit question ${questionNumber}`}
                    onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
                            e.preventDefault();
                            void save();
                        }
                    }}
                >
                    <div className="my-auto flex max-h-[calc(100dvh-1.5rem)] w-full max-w-4xl min-w-0 flex-col overflow-y-auto rounded-2xl border p-3 shadow-2xl sm:max-h-[calc(100dvh-2.5rem)] sm:p-5" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                        <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0">
                                <h2 className="truncate text-base font-semibold sm:text-lg">Edit question {questionNumber} (JSON / SVG)</h2>
                                <p className="mt-0.5 text-xs opacity-65">Paste question JSON or inject inline &lt;svg&gt; diagrams. Press Ctrl/Cmd+S to save.</p>
                            </div>
                            <button type="button" className="shrink-0 rounded-full border px-3 py-1.5 text-xs ui-click" style={{ borderColor: "var(--border)" }} onClick={() => setOpen(false)} disabled={saving}>
                                Close
                            </button>
                        </div>

                        {loading ? <div className="py-10 text-center text-sm opacity-70">Loading question…</div> : (
                            <>
                                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                                    <button type="button" onClick={() => void pasteJson()} disabled={saving} className="inline-flex h-8 items-center rounded-full border px-3 text-xs ui-click" style={{ borderColor: "var(--border)", background: "var(--muted)" }}>Paste JSON</button>
                                    <button type="button" onClick={formatJson} disabled={saving} className="inline-flex h-8 items-center rounded-full border px-3 text-xs ui-click" style={{ borderColor: "var(--border)", background: "transparent" }}>Format JSON</button>
                                    <button type="button" onClick={() => void copyJson()} disabled={saving} className="inline-flex h-8 items-center rounded-full border px-3 text-xs ui-click" style={{ borderColor: "var(--border)", background: "transparent" }}>Copy JSON</button>
                                    <button type="button" onClick={() => setShowPreview((v) => !v)} className="inline-flex h-8 items-center rounded-full border px-3 text-xs ui-click" style={{ borderColor: "var(--border)", background: showPreview ? "var(--muted)" : "transparent" }}>
                                        {showPreview ? "Hide preview" : "Show preview"}
                                    </button>
                                </div>

                                {mode === "standard" ? (
                                    <div className="mt-2">
                                        <SvgQuickInjectBar
                                            rawJson={value}
                                            onUpdateJson={setValue}
                                            onStatus={(msg, err) => {
                                                setNotice(msg);
                                                setError(err);
                                            }}
                                            showOptions={!isNumerical}
                                            disabled={saving}
                                            questionSvg={preview?.imageSvg}
                                            optionSvgs={optionSvgMap}
                                        />
                                    </div>
                                ) : null}

                                <textarea
                                    className="mt-2.5 min-h-[16rem] w-full resize-y rounded-xl border p-3 font-mono text-xs leading-relaxed ui-field sm:text-sm"
                                    style={{ borderColor: "rgba(56,189,248,.4)", background: "#0b1220", color: "#e2e8f0" }}
                                    value={value}
                                    onChange={(event) => setValue(event.target.value)}
                                    spellCheck={false}
                                    aria-label="Question JSON"
                                    disabled={saving}
                                />

                                {showPreview && preview ? (
                                    <div className="mt-3 rounded-xl border p-3" style={{ borderColor: "var(--border)", background: "var(--muted)" }}>
                                        <div className="text-xs font-medium opacity-75">Live preview</div>
                                        <QuestionContent text={preview.questionText} imageUrls={preview.imageUrls} imageSvg={preview.imageSvg} className="mt-2 text-sm" />
                                        {!isNumerical && preview.options.length > 0 ? (
                                            <div className="mt-2 grid gap-2 sm:grid-cols-2">
                                                {preview.options.map((opt) => (
                                                    <div key={opt.key} className="rounded-lg border p-2 text-sm" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                                                        <span className="mr-1 opacity-65">{opt.key}.</span>
                                                        <OptionContent text={opt.text} imageUrls={opt.imageUrls} imageSvg={opt.imageSvg} />
                                                    </div>
                                                ))}
                                            </div>
                                        ) : null}
                                    </div>
                                ) : null}
                            </>
                        )}
                        {error ? <div className="mt-2 max-h-20 overflow-auto break-words text-xs text-tone-danger">{error}</div> : null}
                        {notice ? <div className="mt-2 text-xs text-tone-success">{notice}</div> : null}
                        <div className="mt-3 flex shrink-0 flex-wrap items-center justify-end gap-2">
                            <button type="button" className="rounded-full border px-4 py-2 text-xs ui-click" style={{ borderColor: "var(--border)" }} onClick={() => setOpen(false)} disabled={saving}>Cancel</button>
                            <button type="button" className="rounded-full border px-4 py-2 text-xs font-semibold ui-click" style={{ borderColor: "rgba(59,130,246,.55)", background: "linear-gradient(135deg, rgba(37,99,235,.95), rgba(14,165,233,.9))", color: "#e0f2fe" }} onClick={() => void save()} disabled={saving || loading}>
                                {saving ? "Saving…" : "Save question"}
                            </button>
                        </div>
                    </div>
                </div>
            ) : null}
        </>
    );
}
