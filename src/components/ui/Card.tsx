import type { CSSProperties, ReactNode } from "react";

export type CardTone = "default" | "muted" | "accent" | "warning";
export type CardPadding = "none" | "sm" | "md" | "lg";

const PADDING_CLASS: Record<CardPadding, string> = {
    none: "",
    sm: "p-3 sm:p-4",
    md: "p-3.5 sm:p-5",
    lg: "p-4 sm:p-6",
};

function getToneStyle(tone: CardTone): CSSProperties {
    if (tone === "accent") {
        return {
            borderColor: "rgba(59, 130, 246, 0.5)",
            background: "rgba(37, 99, 235, 0.1)",
        };
    }
    if (tone === "warning") {
        return {
            borderColor: "rgba(245, 158, 11, 0.48)",
            background: "rgba(245, 158, 11, 0.08)",
        };
    }
    if (tone === "muted") {
        return {
            borderColor: "var(--border)",
            background: "var(--muted)",
        };
    }
    return {
        borderColor: "var(--border)",
        background: "var(--card)",
    };
}

export function SurfaceCard({
    children,
    padding = "md",
    tone = "default",
    as = "div",
    className = "",
    style,
}: {
    children: ReactNode;
    padding?: CardPadding;
    tone?: CardTone;
    as?: "div" | "section" | "article";
    className?: string;
    style?: CSSProperties;
}) {
    const Component = as;
    return (
        <Component
            className={`min-w-0 rounded-2xl border ${PADDING_CLASS[padding]} ${className}`.trim()}
            style={{ ...getToneStyle(tone), ...style }}
        >
            {children}
        </Component>
    );
}

export function StatTile({
    label,
    value,
    tone = "default",
    compact = false,
    className = "",
}: {
    label: string;
    value: ReactNode;
    tone?: "default" | "accent" | "warning";
    compact?: boolean;
    className?: string;
}) {
    const toneStyle: CSSProperties = tone === "accent"
        ? { borderColor: "rgba(59, 130, 246, 0.5)", background: "rgba(37, 99, 235, 0.12)" }
        : tone === "warning"
            ? { borderColor: "rgba(245, 158, 11, 0.5)", background: "rgba(245, 158, 11, 0.12)" }
            : { borderColor: "var(--border)", background: "var(--muted)" };

    return (
        <div
            className={`min-w-0 rounded-xl border ${compact ? "px-2 py-2 sm:px-3.5 sm:py-2.5" : "px-3 py-2.5 sm:px-4 sm:py-3"} ${className}`.trim()}
            style={toneStyle}
        >
            <div className="truncate text-[10px] font-medium leading-tight opacity-70 sm:text-[11px]">
                {label}
            </div>
            <div className={`mt-0.5 font-semibold leading-tight tabular-nums ${compact ? "text-base sm:text-xl" : "text-lg sm:text-2xl"}`}>
                {value}
            </div>
        </div>
    );
}

export function SectionHeader({
    title,
    count,
    subtitle,
    action,
    className = "",
}: {
    title: string;
    count?: number;
    subtitle?: string | null;
    action?: ReactNode;
    className?: string;
}) {
    return (
        <div className={`flex min-w-0 items-center justify-between gap-2.5 ${className}`.trim()}>
            <div className="min-w-0">
                <h2 className="flex min-w-0 flex-wrap items-center gap-2 text-base font-semibold leading-snug sm:text-lg">
                    <span className="break-words">{title}</span>
                    {count !== undefined ? (
                        <span
                            className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full border px-1.5 text-[11px] font-medium tabular-nums"
                            style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                        >
                            {count}
                        </span>
                    ) : null}
                </h2>
                {subtitle ? (
                    <div className="mt-0.5 text-[11px] opacity-65 sm:text-xs">{subtitle}</div>
                ) : null}
            </div>
            {action ? <div className="shrink-0">{action}</div> : null}
        </div>
    );
}
