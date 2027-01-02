"use client";

import { useState, type FormEvent } from "react";

type PaperMetadataEditorProps = {
    paperId: string;
    paperType: "main" | "advanced";
    reviewed: boolean;
    source: string | null;
};

export function PaperMetadataEditor({ paperId, paperType, reviewed: initialReviewed, source: initialSource }: PaperMetadataEditorProps) {
    const [reviewed, setReviewed] = useState(initialReviewed);
    const [source, setSource] = useState(initialSource ?? "");
    const [saving, setSaving] = useState(false);
    const [feedback, setFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(null);

    async function saveMetadata(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (saving) return;

        setSaving(true);
        setFeedback(null);
        const endpoint = paperType === "advanced"
            ? `/api/v2/admin/exams/${paperId}`
            : `/api/admin/tests/${paperId}`;

        try {
            const response = await fetch(endpoint, {
                method: "PATCH",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ reviewed, source: source.trim() || null }),
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(result.error ?? "Could not save paper details.");
            setSource(typeof result.paper?.source === "string" ? result.paper.source : source.trim());
            setReviewed(typeof result.paper?.reviewed === "boolean" ? result.paper.reviewed : reviewed);
            setFeedback({ kind: "success", text: "Paper details saved." });
        } catch (error) {
            setFeedback({ kind: "error", text: error instanceof Error ? error.message : "Could not save paper details." });
        } finally {
            setSaving(false);
        }
    }

    return (
        <form onSubmit={saveMetadata} className="mt-3 grid gap-2 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-end">
            <label className="inline-flex min-h-9 items-center gap-2 text-sm">
                <input
                    type="checkbox"
                    checked={reviewed}
                    onChange={(event) => setReviewed(event.target.checked)}
                    disabled={saving}
                    className="h-4 w-4 accent-emerald-500"
                />
                Reviewed
            </label>
            <label className="grid min-w-0 gap-1 text-xs">
                <span className="opacity-70">Source of paper</span>
                <input
                    type="text"
                    value={source}
                    onChange={(event) => setSource(event.target.value)}
                    maxLength={1000}
                    disabled={saving}
                    placeholder="e.g. JEE Main 2025, coaching institute, or book"
                    className="h-9 w-full min-w-0 rounded-lg border px-3 text-sm ui-field"
                    style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                />
            </label>
            <button
                type="submit"
                disabled={saving}
                className="inline-flex h-9 items-center justify-center rounded-full border px-4 text-xs ui-click disabled:opacity-60"
                style={{ borderColor: "var(--border)", background: "var(--muted)" }}
            >
                {saving ? "Saving…" : "Save details"}
            </button>
            {feedback ? (
                <div className={`text-xs sm:col-span-3 ${feedback.kind === "error" ? "text-tone-danger" : "text-tone-success"}`} role={feedback.kind === "error" ? "alert" : "status"}>
                    {feedback.text}
                </div>
            ) : null}
        </form>
    );
}
