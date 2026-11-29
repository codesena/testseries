"use client";

import type { ReactNode } from "react";
import { useEffect } from "react";

export function MobilePaletteToggle({
    expanded,
    onClick,
}: {
    expanded: boolean;
    onClick: () => void;
}) {
    return (
        <button
            type="button"
            className="exam-mobile-palette-toggle hidden h-9 w-9 items-center justify-center rounded-lg border ui-click"
            style={{ borderColor: "var(--border)", background: "var(--muted)" }}
            aria-label={expanded ? "Question palette open" : "Open question palette"}
            aria-expanded={expanded}
            aria-controls="mobile-question-palette"
            title="Question palette"
            onClick={onClick}
        >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
        </button>
    );
}

export function MobileQuestionPaletteSheet({
    open,
    onClose,
    children,
}: {
    open: boolean;
    onClose: () => void;
    children: ReactNode;
}) {
    useEffect(() => {
        if (!open) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") onClose();
        };
        document.addEventListener("keydown", handleKeyDown);
        return () => document.removeEventListener("keydown", handleKeyDown);
    }, [onClose, open]);

    if (!open) return null;

    return (
        <div className="exam-mobile-palette-backdrop" onClick={onClose}>
            <section
                className="exam-mobile-palette-sheet"
                id="mobile-question-palette"
                role="dialog"
                aria-modal="true"
                aria-labelledby="mobile-question-palette-title"
                onClick={(event) => event.stopPropagation()}
            >
                <div className="exam-mobile-palette-heading mb-2 flex items-center justify-between gap-3">
                    <h2 id="mobile-question-palette-title" className="text-sm font-semibold">Question palette</h2>
                    <button
                        type="button"
                        className="inline-flex h-8 items-center justify-center rounded-full border px-3 text-xs ui-click"
                        style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                        onClick={onClose}
                    >
                        Close
                    </button>
                </div>
                <div className="min-w-0">{children}</div>
            </section>
        </div>
    );
}
