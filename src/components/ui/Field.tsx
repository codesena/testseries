import { forwardRef, type InputHTMLAttributes, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

export function SelectField({
    className = "",
    children,
    ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
    return (
        <div className="relative min-w-0">
            <select
                className={`h-9 w-full min-w-0 appearance-none rounded-xl border pl-3 pr-8 text-xs ui-field ${className}`.trim()}
                style={{
                    borderColor: "var(--border)",
                    background: "var(--muted)",
                    color: "var(--foreground)",
                }}
                {...props}
            >
                {children}
            </select>
            <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-2.5 inline-flex items-center opacity-70"
                style={{ color: "var(--foreground)" }}
            >
                <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M6 8l4 4 4-4" />
                </svg>
            </span>
        </div>
    );
}

export function SearchField({
    className = "",
    ...props
}: InputHTMLAttributes<HTMLInputElement>) {
    return (
        <div className="relative min-w-0 flex-1">
            <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-2.5 inline-flex items-center opacity-60"
                style={{ color: "var(--foreground)" }}
            >
                <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="9" cy="9" r="5.5" />
                    <path d="M13.2 13.2L17 17" />
                </svg>
            </span>
            <input
                type="search"
                className={`h-9 w-full min-w-0 rounded-xl border pl-8 pr-3 text-xs ui-field ${className}`.trim()}
                style={{
                    borderColor: "var(--border)",
                    background: "var(--muted)",
                    color: "var(--foreground)",
                }}
                {...props}
            />
        </div>
    );
}

export const NoteTextarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
    function NoteTextarea({ className = "", style, ...props }, ref) {
        return (
            <textarea
                ref={ref}
                className={`w-full resize-y rounded-xl border px-3 py-2 text-xs leading-relaxed ui-field sm:text-sm ${className}`.trim()}
                style={{
                    borderColor: "var(--border)",
                    background: "var(--card)",
                    color: "var(--foreground)",
                    ...style,
                }}
                {...props}
            />
        );
    },
);
