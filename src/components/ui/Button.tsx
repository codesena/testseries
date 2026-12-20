import Link from "next/link";
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "warning" | "danger";
export type ButtonSize = "xs" | "sm" | "md";

const SIZE_CLASS: Record<ButtonSize, string> = {
    xs: "h-7 px-2.5 text-[11px] ui-chip",
    sm: "h-8 px-3 text-xs ui-chip",
    md: "h-9 px-3.5 text-xs sm:text-sm ui-click",
};

function getButtonStyle(variant: ButtonVariant, active: boolean): CSSProperties {
    if (variant === "primary") {
        return {
            borderColor: "rgba(59, 130, 246, 0.58)",
            background: "linear-gradient(135deg, rgba(37, 99, 235, 0.96), rgba(14, 165, 233, 0.92))",
            color: "#e0f2fe",
        };
    }

    if (variant === "warning") {
        if (active) {
            return {
                borderColor: "rgba(245, 158, 11, 0.72)",
                background: "linear-gradient(135deg, rgba(217, 119, 6, 0.95), rgba(245, 158, 11, 0.9))",
                color: "#fffbeb",
            };
        }
        return {
            borderColor: "rgba(245, 158, 11, 0.48)",
            background: "rgba(245, 158, 11, 0.1)",
            color: "var(--foreground)",
        };
    }

    if (variant === "danger") {
        return {
            borderColor: "rgba(239, 68, 68, 0.4)",
            background: active ? "rgba(239, 68, 68, 0.14)" : "transparent",
            color: "#ef4444",
        };
    }

    if (variant === "ghost") {
        if (active) {
            return {
                borderColor: "rgba(59, 130, 246, 0.55)",
                background: "rgba(37, 99, 235, 0.14)",
                color: "var(--foreground)",
            };
        }
        return {
            borderColor: "var(--border)",
            background: "transparent",
            color: "var(--foreground)",
        };
    }

    if (active) {
        return {
            borderColor: "rgba(59, 130, 246, 0.6)",
            background: "rgba(37, 99, 235, 0.18)",
            color: "var(--foreground)",
        };
    }
    return {
        borderColor: "var(--border)",
        background: "var(--muted)",
        color: "var(--foreground)",
    };
}

export function UiButton({
    variant = "secondary",
    size = "sm",
    active = false,
    type = "button",
    className = "",
    style,
    children,
    ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: ButtonVariant;
    size?: ButtonSize;
    active?: boolean;
}) {
    return (
        <button
            type={type}
            className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full border font-medium whitespace-nowrap ${SIZE_CLASS[size]} ${className}`.trim()}
            style={{ ...getButtonStyle(variant, active), ...style }}
            {...props}
        >
            {children}
        </button>
    );
}

export function UiLinkButton({
    href,
    variant = "secondary",
    size = "sm",
    active = false,
    className = "",
    style,
    children,
}: {
    href: string;
    variant?: ButtonVariant;
    size?: ButtonSize;
    active?: boolean;
    className?: string;
    style?: CSSProperties;
    children: ReactNode;
}) {
    return (
        <Link
            href={href}
            className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full border font-medium whitespace-nowrap ${SIZE_CLASS[size]} ${className}`.trim()}
            style={{ ...getButtonStyle(variant, active), ...style }}
        >
            {children}
        </Link>
    );
}

export function FilterChip({
    label,
    count,
    active = false,
    tone = "accent",
    title,
    onClick,
}: {
    label: string;
    count?: number;
    active?: boolean;
    tone?: "accent" | "warning";
    title?: string;
    onClick: () => void;
}) {
    const chipStyle: CSSProperties = tone === "warning"
        ? active
            ? {
                borderColor: "rgba(245, 158, 11, 0.72)",
                background: "rgba(245, 158, 11, 0.18)",
                color: "var(--foreground)",
            }
            : {
                borderColor: "var(--border)",
                background: "var(--muted)",
                color: "var(--foreground)",
            }
        : active
            ? {
                borderColor: "rgba(59, 130, 246, 0.62)",
                background: "rgba(37, 99, 235, 0.18)",
                color: "var(--foreground)",
            }
            : {
                borderColor: "var(--border)",
                background: "var(--muted)",
                color: "var(--foreground)",
            };

    const countBg = active
        ? tone === "warning"
            ? "rgba(245, 158, 11, 0.25)"
            : "rgba(59, 130, 246, 0.28)"
        : "color-mix(in srgb, var(--foreground) 9%, transparent)";

    return (
        <button
            type="button"
            aria-pressed={active}
            title={title}
            onClick={onClick}
            className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full border px-3 text-xs font-medium whitespace-nowrap ui-chip"
            style={chipStyle}
        >
            <span>{label}</span>
            {count !== undefined ? (
                <span
                    className="inline-flex min-w-[1.25rem] items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none tabular-nums"
                    style={{ background: countBg }}
                >
                    {count}
                </span>
            ) : null}
        </button>
    );
}

export function SegmentedControl<T extends string>({
    options,
    value,
    onChange,
    ariaLabel,
    className = "",
}: {
    options: ReadonlyArray<{ id: T; label: string }>;
    value: T;
    onChange: (value: T) => void;
    ariaLabel: string;
    className?: string;
}) {
    return (
        <div
            role="group"
            aria-label={ariaLabel}
            className={`inline-flex max-w-full items-center gap-1 overflow-x-auto no-scrollbar rounded-xl border p-1 ${className}`.trim()}
            style={{ borderColor: "var(--border)", background: "var(--muted)" }}
        >
            {options.map((option) => {
                const active = option.id === value;
                return (
                    <button
                        key={option.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onChange(option.id)}
                        className="inline-flex h-7 shrink-0 items-center justify-center rounded-lg px-2.5 text-xs font-medium whitespace-nowrap ui-chip sm:px-3"
                        style={active
                            ? {
                                background: "linear-gradient(135deg, rgba(37, 99, 235, 0.96), rgba(14, 165, 233, 0.92))",
                                color: "#e0f2fe",
                            }
                            : {
                                background: "transparent",
                                color: "var(--foreground)",
                                opacity: 0.82,
                            }}
                    >
                        {option.label}
                    </button>
                );
            })}
        </div>
    );
}
