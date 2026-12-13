"use client";

import { useState } from "react";

type EditorMode = "standard" | "advanced";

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
    const endpoint = mode === "advanced"
        ? `/api/v2/admin/questions/${questionId}`
        : `/api/admin/questions/${questionId}`;

    async function openEditor() {
        setOpen(true);
        setLoading(true);
        setError(null);
        try {
            const response = await fetch(endpoint, { cache: "no-store" });
            const result = await response.json().catch(() => null) as { question?: unknown; error?: string } | null;
            if (!response.ok || !result?.question) {
                throw new Error(result?.error || `Could not load question (${response.status}).`);
            }
            setValue(JSON.stringify(result.question, null, 2));
        } catch (e) {
            setError(e instanceof Error ? e.message : "Could not load question.");
        } finally {
            setLoading(false);
        }
    }

    async function save() {
        if (saving) return;
        let parsed: unknown;
        try {
            parsed = JSON.parse(value);
        } catch {
            setError("The question JSON is not valid. Fix the syntax and try again.");
            return;
        }

        setSaving(true);
        setError(null);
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

    return (
        <>
            <button
                type="button"
                className="inline-flex h-8 shrink-0 items-center justify-center rounded-full border px-3 text-xs font-medium whitespace-nowrap ui-click"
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
                >
                    <div className="my-auto flex h-[82dvh] max-h-[calc(100dvh-1.5rem)] w-full max-w-3xl min-w-0 flex-col rounded-2xl border p-3 shadow-2xl sm:max-h-[calc(100dvh-2.5rem)] sm:p-5" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                        <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0">
                                <h2 className="truncate text-base font-semibold sm:text-lg">Edit question {questionNumber}</h2>
                                <p className="mt-0.5 text-xs opacity-65">Update the question JSON, including its answer and media.</p>
                            </div>
                            <button type="button" className="shrink-0 rounded-full border px-3 py-1.5 text-xs ui-click" style={{ borderColor: "var(--border)" }} onClick={() => setOpen(false)} disabled={saving}>
                                Close
                            </button>
                        </div>
                        {loading ? <div className="py-10 text-center text-sm opacity-70">Loading question…</div> : (
                            <textarea
                                className="mt-3 min-h-0 w-full flex-1 resize-y rounded-xl border p-3 font-mono text-xs leading-relaxed ui-field sm:text-sm"
                                style={{ borderColor: "var(--border)", background: "var(--background)" }}
                                value={value}
                                onChange={(event) => setValue(event.target.value)}
                                spellCheck={false}
                                aria-label="Question JSON"
                                disabled={saving}
                            />
                        )}
                        {error ? <div className="mt-2 max-h-20 overflow-auto break-words text-xs text-red-400">{error}</div> : null}
                        <div className="mt-3 flex shrink-0 flex-wrap items-center justify-end gap-2">
                            <button type="button" className="rounded-full border px-4 py-2 text-sm ui-click" style={{ borderColor: "var(--border)" }} onClick={() => setOpen(false)} disabled={saving}>Cancel</button>
                            <button type="button" className="rounded-full border px-4 py-2 text-sm font-medium ui-click" style={{ borderColor: "rgba(59,130,246,.5)", background: "rgba(37,99,235,.2)" }} onClick={() => void save()} disabled={saving || loading}>
                                {saving ? "Saving…" : "Save question"}
                            </button>
                        </div>
                    </div>
                </div>
            ) : null}
        </>
    );
}
