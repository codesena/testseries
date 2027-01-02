import type { CSSProperties, ReactNode } from "react";

export type BadgeTone = "neutral" | "accent" | "success" | "danger" | "warning";

function getBadgeStyle(tone: BadgeTone): CSSProperties {
    switch (tone) {
        case "accent":
            return { borderColor: "var(--accent-border)", background: "var(--accent-bg)", color: "var(--accent-fg)" };
        case "success":
            return { borderColor: "var(--success-border)", background: "var(--success-bg)", color: "var(--success-fg)" };
        case "danger":
            return { borderColor: "var(--danger-border)", background: "var(--danger-bg)", color: "var(--danger-fg)" };
        case "warning":
            return { borderColor: "var(--warning-border)", background: "var(--warning-bg)", color: "var(--warning-fg)" };
        default:
            return { borderColor: "var(--border)", background: "var(--muted)", color: "var(--foreground)" };
    }
}

export function Badge({
    children,
    tone = "neutral",
    size = "xs",
    className = "",
    style,
}: {
    children: ReactNode;
    tone?: BadgeTone;
    size?: "xs" | "sm";
    className?: string;
    style?: CSSProperties;
}) {
    const sizeClass = size === "sm" ? "px-2.5 py-0.5 text-[11px]" : "px-2 py-0.5 text-[10px]";
    return (
        <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full border font-semibold leading-tight whitespace-nowrap ${sizeClass} ${className}`.trim()}
            style={{ ...getBadgeStyle(tone), ...style }}
        >
            {children}
        </span>
    );
}
