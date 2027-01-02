"use client";

import { useState } from "react";

export function QuestionDeleteButton({ endpoint, confirmText }: { endpoint: string; confirmText: string }) {
    const [deleting, setDeleting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function removeQuestion() {
        if (deleting || !window.confirm(confirmText)) return;
        setDeleting(true);
        setError(null);
        try {
            const response = await fetch(endpoint, { method: "DELETE" });
            const result = await response.json().catch(() => ({})) as { error?: string };
            if (!response.ok) throw new Error(result.error ?? `Delete failed (${response.status})`);
            window.location.reload();
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Failed to remove question.");
        } finally {
            setDeleting(false);
        }
    }

    return (
        <div className="flex flex-col items-start gap-1">
            <button
                type="button"
                disabled={deleting}
                onClick={() => void removeQuestion()}
                className="inline-flex h-9 items-center justify-center rounded-full border px-3 text-xs whitespace-nowrap ui-click disabled:opacity-60"
                style={{ borderColor: "var(--danger-border)", background: "var(--danger-bg)", color: "var(--danger-fg)" }}
            >
                {deleting ? "Removing…" : "Remove question"}
            </button>
            {error ? <span className="max-w-56 text-xs text-tone-danger" role="alert">{error}</span> : null}
        </div>
    );
}
