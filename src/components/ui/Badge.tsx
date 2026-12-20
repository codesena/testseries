import type { CSSProperties, ReactNode } from "react";

export type BadgeTone = "neutral" | "accent" | "success" | "danger" | "warning";

const TONE_CLASS: Record<BadgeTone, string> = {
    neutral: "",
    accent: "text-blue-500",
    success: "text-emerald-500",
    danger: "text-red-500",
    warning: "text-amber-500",
};

function getBadgeStyle(tone: BadgeTone): CSSProperties {
    switch (tone) {
        case "accent":
            return { borderColor: "rgba(59, 130, 246, 0.45)", background: "rgba(59, 130, 246, 0.12)" };
        case "success":
            return { borderColor: "rgba(16, 185, 129, 0.48)", background: "rgba(16, 185, 129, 0.12)" };
        case "danger":
            return { borderColor: "rgba(239, 68, 68, 0.45)", background: "rgba(239, 68, 68, 0.1)" };
        case "warning":
            return { borderColor: "rgba(245, 158, 11, 0.52)", background: "rgba(245, 158, 11, 0.12)" };
        default:
            return { borderColor: "var(--border)", background: "var(--muted)" };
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
            className={`inline-flex shrink-0 items-center gap-1 rounded-full border font-semibold leading-tight whitespace-nowrap ${sizeClass} ${TONE_CLASS[tone]} ${className}`.trim()}
            style={{ ...getBadgeStyle(tone), ...style }}
        >
            {children}
        </span>
    );
}
