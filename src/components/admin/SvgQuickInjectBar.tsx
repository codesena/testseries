"use client";

import { useState } from "react";
import {
    extractSvgMarkup,
    formatSvgByteSize,
    injectOptionSvgIntoJson,
    injectQuestionSvgIntoJson,
} from "@/lib/question-json";

type SvgTarget = "question" | "A" | "B" | "C" | "D";

type SvgQuickInjectBarProps = {
    rawJson: string;
    onUpdateJson: (nextRaw: string) => void;
    onStatus?: (message: string | null, error: string | null) => void;
    showOptions?: boolean;
    disabled?: boolean;
    questionSvg?: string | null;
    optionSvgs?: Partial<Record<"A" | "B" | "C" | "D", string | null>>;
};

export function SvgQuickInjectBar({
    rawJson,
    onUpdateJson,
    onStatus,
    showOptions = true,
    disabled = false,
    questionSvg,
    optionSvgs = {},
}: SvgQuickInjectBarProps) {
    const [manualTarget, setManualTarget] = useState<SvgTarget | null>(null);
    const [manualDraft, setManualDraft] = useState("");

    function applySvg(target: SvgTarget, svgMarkup: string | null) {
        const result = target === "question"
            ? injectQuestionSvgIntoJson(rawJson, svgMarkup)
            : injectOptionSvgIntoJson(rawJson, target, svgMarkup);

        if (!result.ok) {
            onStatus?.(null, result.error);
            return false;
        }

        onUpdateJson(result.nextRaw);
        const label = target === "question" ? "Question SVG" : `Option ${target} SVG`;
        onStatus?.(
            svgMarkup ? `${label} inserted (${formatSvgByteSize(svgMarkup)}).` : `${label} cleared.`,
            null,
        );
        return true;
    }

    async function handleQuickPaste(target: SvgTarget) {
        if (disabled) return;
        const currentValue = target === "question" ? (questionSvg ?? "") : (optionSvgs[target] ?? "");

        try {
            if (navigator.clipboard?.readText) {
                const clip = await navigator.clipboard.readText();
                const extracted = extractSvgMarkup(clip);
                if (extracted && /<svg(?:\s|>)/i.test(extracted)) {
                    if (applySvg(target, extracted)) {
                        setManualTarget(null);
                        setManualDraft("");
                        return;
                    }
                }
            }
        } catch {
            // Clipboard permission unavailable; fall back to manual paste box below.
        }

        setManualTarget(target);
        setManualDraft(currentValue);
        onStatus?.(
            null,
            null,
        );
    }

    const targets: Array<{ id: SvgTarget; label: string; current: string | null | undefined }> = [
        { id: "question", label: "Question SVG", current: questionSvg },
        ...(showOptions
            ? (["A", "B", "C", "D"] as const).map((key) => ({
                id: key as SvgTarget,
                label: `Opt ${key} SVG`,
                current: optionSvgs[key],
            }))
            : []),
    ];

    return (
        <div className="rounded-xl border p-2.5" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] font-medium opacity-75">
                    Quick SVG paste (auto-escapes into JSON)
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                    {targets.map((item) => {
                        const hasSvg = Boolean(item.current && item.current.trim());
                        const isOpen = manualTarget === item.id;
                        return (
                            <div key={item.id} className="inline-flex items-center">
                                <button
                                    type="button"
                                    disabled={disabled}
                                    onClick={() => void handleQuickPaste(item.id)}
                                    title={hasSvg
                                        ? `Paste clipboard SVG to replace ${item.label} (${formatSvgByteSize(item.current)})`
                                        : `Paste clipboard <svg> into ${item.label}`}
                                    className={`inline-flex h-7 items-center gap-1 border px-2.5 text-[11px] whitespace-nowrap ui-click disabled:opacity-50 ${hasSvg ? "rounded-l-full border-r-0" : "rounded-full"}`}
                                    style={isOpen
                                        ? {
                                            borderColor: "rgba(59, 130, 246, 0.65)",
                                            background: "rgba(37, 99, 235, 0.2)",
                                        }
                                        : hasSvg
                                            ? {
                                                borderColor: "rgba(16, 185, 129, 0.55)",
                                                background: "rgba(16, 185, 129, 0.12)",
                                            }
                                            : { borderColor: "var(--border)", background: "var(--muted)" }}
                                >
                                    <span>{hasSvg ? "✓" : "+"}</span>
                                    <span>{item.label}</span>
                                    {hasSvg ? <span className="opacity-70">({formatSvgByteSize(item.current)})</span> : null}
                                </button>
                                {hasSvg ? (
                                    <button
                                        type="button"
                                        disabled={disabled}
                                        onClick={() => {
                                            applySvg(item.id, null);
                                            if (manualTarget === item.id) {
                                                setManualTarget(null);
                                                setManualDraft("");
                                            }
                                        }}
                                        aria-label={`Clear ${item.label}`}
                                        title={`Clear ${item.label}`}
                                        className="inline-flex h-7 items-center justify-center rounded-r-full border px-2 text-[11px] ui-click disabled:opacity-50"
                                        style={{
                                            borderColor: "rgba(16, 185, 129, 0.55)",
                                            background: "rgba(16, 185, 129, 0.08)",
                                        }}
                                    >
                                        ×
                                    </button>
                                ) : null}
                            </div>
                        );
                    })}
                </div>
            </div>

            {manualTarget ? (
                <div className="mt-2.5 border-t pt-2.5" style={{ borderColor: "var(--border)" }}>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-medium">
                            Paste raw &lt;svg&gt;…&lt;/svg&gt; for {manualTarget === "question" ? "Question" : `Option ${manualTarget}`}
                        </span>
                        <span className="text-[11px] opacity-65">
                            Paste directly below — quotes &amp; newlines are JSON-escaped automatically
                        </span>
                    </div>
                    <textarea
                        autoFocus
                        spellCheck={false}
                        value={manualDraft}
                        onChange={(e) => setManualDraft(e.target.value)}
                        onPaste={(e) => {
                            const pasted = e.clipboardData.getData("text");
                            const extracted = extractSvgMarkup(pasted);
                            if (extracted && /<svg(?:\s|>)/i.test(extracted)) {
                                e.preventDefault();
                                setManualDraft(extracted);
                                if (applySvg(manualTarget, extracted)) {
                                    setManualTarget(null);
                                    setManualDraft("");
                                }
                            }
                        }}
                        placeholder="<svg viewBox='0 0 300 200' xmlns='http://www.w3.org/2000/svg'>...</svg>"
                        className="mt-1.5 w-full min-h-[110px] rounded-lg border px-2.5 py-2 font-mono text-xs ui-field"
                        style={{ borderColor: "var(--border)", background: "var(--background)", color: "var(--foreground)" }}
                    />
                    <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5">
                        <button
                            type="button"
                            onClick={() => {
                                setManualTarget(null);
                                setManualDraft("");
                            }}
                            className="inline-flex h-7 items-center rounded-full border px-3 text-[11px] ui-click"
                            style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                        >
                            Close
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                const extracted = extractSvgMarkup(manualDraft);
                                if (!extracted) {
                                    applySvg(manualTarget, null);
                                    setManualTarget(null);
                                    setManualDraft("");
                                    return;
                                }
                                if (applySvg(manualTarget, extracted)) {
                                    setManualTarget(null);
                                    setManualDraft("");
                                }
                            }}
                            className="inline-flex h-7 items-center rounded-full border px-3 text-[11px] font-medium ui-click"
                            style={{
                                borderColor: "rgba(59, 130, 246, 0.55)",
                                background: "linear-gradient(135deg, rgba(37,99,235,0.95), rgba(14,165,233,0.9))",
                                color: "#e0f2fe",
                            }}
                        >
                            Apply SVG to JSON
                        </button>
                    </div>
                </div>
            ) : null}
        </div>
    );
}
