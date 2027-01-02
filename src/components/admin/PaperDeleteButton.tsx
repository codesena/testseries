"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function PaperDeleteButton({
    endpoint,
    paperTitle,
}: {
    endpoint: string;
    paperTitle: string;
}) {
    const router = useRouter();
    const [deleting, setDeleting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function removePaper() {
        if (deleting || !window.confirm(`Delete “${paperTitle}”? This cannot be undone.`)) return;
        setDeleting(true);
        setError(null);
        try {
            const response = await fetch(endpoint, { method: "DELETE" });
            const result = await response.json().catch(() => ({})) as { error?: string };
            if (!response.ok) throw new Error(result.error ?? `Delete failed (${response.status})`);
            router.refresh();
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Failed to delete paper.");
        } finally {
            setDeleting(false);
        }
    }

    return (
        <div className="flex flex-col items-start gap-1">
            <button
                type="button"
                disabled={deleting}
                onClick={() => void removePaper()}
                className="inline-flex h-9 items-center justify-center rounded-full border px-3 text-xs ui-click disabled:opacity-60"
                style={{ borderColor: "var(--danger-border)", background: "var(--danger-bg)", color: "var(--danger-fg)" }}
            >
                {deleting ? "Deleting…" : "Delete paper"}
            </button>
            {error ? <span className="max-w-56 text-xs text-tone-danger" role="alert">{error}</span> : null}
        </div>
    );
}
