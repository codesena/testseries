"use client";

import { useEffect, useMemo, useState } from "react";
import { stripCodeFences } from "@/lib/question-json";

function highlightedJson(raw: string): string {
    const escaped = raw.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return escaped.replace(/("(?:\\.|[^"\\])*"\s*:)|("(?:\\.|[^"\\])*")|(-?\d+(?:\.\d+)?)|\b(true|false)\b|\b(null)\b/g, (token, key, string, number, bool, nil) => {
        if (key) return `<span class="text-sky-300">${key}</span>`;
        if (string) return `<span class="text-emerald-300">${string}</span>`;
        if (number) return `<span class="text-amber-300">${number}</span>`;
        if (bool) return `<span class="text-violet-300">${bool}</span>`;
        return `<span class="text-rose-300">${nil}</span>`;
    });
}

export function PaperJsonEditor({
    endpoint,
    method = "PUT",
    initialJson,
    open,
    readOnly = false,
    onClose,
    onSaved,
}: {
    endpoint: string;
    method?: "PUT" | "POST";
    initialJson?: unknown;
    open: boolean;
    readOnly?: boolean;
    onClose: () => void;
    onSaved?: (data?: unknown) => void;
}) {
    const [raw, setRaw] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [message, setMessage] = useState<string | null>(null);

    useEffect(() => {
        if (!open) return;
        if (method === "POST") {
            setRaw(JSON.stringify(initialJson ?? {}, null, 2));
            setError(null);
            setMessage(null);
            return;
        }
        setBusy(true);
        setError(null);
        setMessage(null);
        fetch(endpoint)
            .then(async (response) => {
                const data = await response.json().catch(() => ({}));
                if (!response.ok) throw new Error(data.error ?? "Could not load paper JSON");
                return data;
            })
            .then((data) => setRaw(JSON.stringify(data.paper ?? data.json ?? data.exam ?? data, null, 2)))
            .catch((e) => setError(e instanceof Error ? e.message : "Could not load paper JSON"))
            .finally(() => setBusy(false));
    }, [endpoint, initialJson, method, open, readOnly]);

    const jsonStatus = useMemo(() => {
        const cleaned = stripCodeFences(raw);
        if (!cleaned) return { valid: false as const, label: "Empty" };
        try {
            const parsed = JSON.parse(cleaned) as Record<string, unknown>;
            const questionCount = Array.isArray(parsed?.questions) ? parsed.questions.length : null;
            return {
                valid: true as const,
                label: questionCount !== null
                    ? `Valid JSON · ${questionCount} question${questionCount === 1 ? "" : "s"}`
                    : "Valid JSON",
            };
        } catch {
            return { valid: false as const, label: "Invalid JSON syntax" };
        }
    }, [raw]);

    if (!open) return null;

    async function save() {
        if (readOnly || busy) return;
        let parsed: unknown;
        try {
            parsed = JSON.parse(stripCodeFences(raw));
        } catch {
            setError("Invalid JSON. Fix the syntax before saving.");
            return;
        }
        setBusy(true);
        setError(null);
        setMessage(null);
        try {
            const response = await fetch(endpoint, {
                method,
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(parsed),
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.error ?? "Could not save paper JSON");
            setMessage("Paper JSON saved.");
            onSaved?.(data);
        } catch (e) {
            setError(e instanceof Error ? e.message : "Could not save paper JSON");
        } finally {
            setBusy(false);
        }
    }

    async function copyJson() {
        try {
            await navigator.clipboard.writeText(raw);
            setError(null);
            setMessage("JSON copied to clipboard.");
        } catch {
            setError("Could not copy JSON. Please select and copy it manually.");
        }
    }

    async function pasteJson() {
        if (readOnly || busy) return;
        try {
            const text = await navigator.clipboard.readText();
            const cleaned = stripCodeFences(text);
            if (!cleaned) {
                setError("Clipboard is empty.");
                return;
            }
            try {
                const formatted = JSON.stringify(JSON.parse(cleaned), null, 2);
                setRaw(formatted);
                setError(null);
                setMessage("Pasted and formatted JSON from clipboard.");
            } catch {
                setRaw(cleaned);
                setMessage(null);
                setError("Pasted text is not valid JSON yet — check syntax before saving.");
            }
        } catch {
            setError("Could not read clipboard. Paste directly inside the code editor with Ctrl/Cmd+V.");
        }
    }

    function formatJson() {
        try {
            setRaw(JSON.stringify(JSON.parse(stripCodeFences(raw)), null, 2));
            setError(null);
            setMessage("JSON formatted.");
        } catch {
            setError("Invalid JSON. Fix the syntax before formatting.");
        }
    }

    return (
        <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-3"
            onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s" && !readOnly) {
                    e.preventDefault();
                    void save();
                }
            }}
        >
            <div className="flex max-h-[94dvh] w-full max-w-5xl flex-col rounded-2xl border p-4 shadow-2xl" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-base font-semibold">{readOnly ? "Whole paper JSON" : "Edit whole paper JSON"}</h2>
                            {!busy || raw ? (
                                <span
                                    className="inline-flex h-6 items-center rounded-full border px-2.5 text-[11px]"
                                    style={jsonStatus.valid
                                        ? { borderColor: "rgba(16,185,129,0.5)", background: "rgba(16,185,129,0.12)" }
                                        : { borderColor: "rgba(239,68,68,0.5)", background: "rgba(239,68,68,0.12)" }}
                                >
                                    {jsonStatus.label}
                                </span>
                            ) : null}
                        </div>
                        <p className="mt-0.5 text-xs opacity-70">
                            {readOnly
                                ? "Read-only JSON of the complete paper, including question order, text, and inline SVG diagrams."
                                : "Paste or edit complete paper JSON with inline SVG diagrams (imageSvg). Press Ctrl/Cmd+S to save."}
                        </p>
                    </div>
                    <button type="button" onClick={onClose} className="rounded-full border px-3 py-1.5 text-xs ui-click" style={{ borderColor: "var(--border)" }}>Close</button>
                </div>
                {error ? <div className="mb-2 rounded-lg border p-2 text-xs text-tone-danger" style={{ borderColor: "var(--danger-border)", background: "var(--danger-bg)" }}>{error}</div> : null}
                {message ? <div className="mb-2 rounded-lg border p-2 text-xs text-tone-success" style={{ borderColor: "var(--success-border)", background: "var(--success-bg)" }}>{message}</div> : null}
                {readOnly ? (
                    busy && !raw ? (
                        <div className="flex min-h-[55vh] flex-1 items-center justify-center rounded-xl border text-sm opacity-70" style={{ borderColor: "var(--border)" }}>
                            Loading paper JSON…
                        </div>
                    ) : (
                        <pre
                            className="min-h-[55vh] max-h-[70dvh] flex-1 overflow-auto rounded-xl border p-3 font-mono text-xs leading-5"
                            style={{ borderColor: "rgba(167,139,250,.45)", background: "linear-gradient(135deg, #111827, #172554)", color: "#cbd5e1" }}
                            dangerouslySetInnerHTML={{ __html: highlightedJson(raw || "") }}
                        />
                    )
                ) : (
                    <div className="grid min-h-[55vh] flex-1 gap-3 lg:grid-cols-2">
                        <textarea
                            className="min-h-[55vh] resize-y rounded-xl border p-3 font-mono text-xs leading-5 outline-none"
                            style={{ borderColor: "rgba(56,189,248,.45)", background: "#0b1220", color: "#e2e8f0" }}
                            value={raw}
                            onChange={(e) => setRaw(e.target.value)}
                            disabled={busy && !raw}
                            spellCheck={false}
                            aria-label="Paper JSON editor"
                        />
                        <pre className="min-h-[55vh] overflow-auto rounded-xl border p-3 font-mono text-xs leading-5" style={{ borderColor: "rgba(167,139,250,.45)", background: "linear-gradient(135deg, #111827, #172554)", color: "#cbd5e1" }} dangerouslySetInnerHTML={{ __html: highlightedJson(raw || "// JSON preview") }} />
                    </div>
                )}
                <div className="mt-3 flex flex-wrap justify-end gap-2">
                    {!readOnly ? (
                        <>
                            <button type="button" className="rounded-full border px-3 py-1.5 text-xs ui-click" style={{ borderColor: "var(--border)", background: "var(--muted)" }} onClick={() => void pasteJson()} disabled={busy}>Paste JSON</button>
                            <button type="button" className="rounded-full border px-3 py-1.5 text-xs ui-click" style={{ borderColor: "var(--border)" }} onClick={formatJson} disabled={busy || !raw}>Format JSON</button>
                        </>
                    ) : null}
                    <button type="button" className="rounded-full border px-3 py-1.5 text-xs ui-click" style={{ borderColor: "var(--border)" }} onClick={() => void copyJson()} disabled={busy || !raw}>Copy JSON</button>
                    {!readOnly ? (
                        <button type="button" className="rounded-full border px-4 py-1.5 text-xs font-semibold ui-click" style={{ borderColor: "rgba(59,130,246,.5)", background: "rgba(37,99,235,.85)", color: "white" }} onClick={() => void save()} disabled={busy}>{busy ? "Saving..." : "Save paper JSON"}</button>
                    ) : null}
                </div>
            </div>
        </div>
    );
}
