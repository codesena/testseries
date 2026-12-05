"use client";

export type QuestionFilterValue = "all" | "incorrect" | "unattempted" | "over4" | "incorrect-over4";

type QuestionReportFilterBarProps = {
    value: QuestionFilterValue;
    onChange: (value: QuestionFilterValue) => void;
    filteredCount: number;
    counts: Record<QuestionFilterValue, number>;
};

const FILTERS: Array<{ value: QuestionFilterValue; label: string; description: string }> = [
    { value: "all", label: "All", description: "Show all questions" },
    { value: "incorrect", label: "Incorrect", description: "Show incorrectly attempted questions" },
    { value: "unattempted", label: "Unattempted", description: "Show questions that were not attempted" },
    { value: "over4", label: "> 4 min", description: "Show questions taking more than four minutes" },
    { value: "incorrect-over4", label: "Incorrect + > 4 min", description: "Show incorrectly attempted questions taking more than four minutes" },
];

export function QuestionReportFilterBar({ value, onChange, filteredCount, counts }: QuestionReportFilterBarProps) {
    const totalCount = counts.all;

    return (
        <div className="report-print-controls flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between xl:justify-end">
            <div className="flex min-w-0 flex-wrap gap-2" role="group" aria-label="Filter report questions">
                {FILTERS.map((filter) => {
                    const active = value === filter.value;
                    return (
                        <button
                            key={filter.value}
                            type="button"
                            aria-pressed={active}
                            title={filter.description}
                            onClick={() => onChange(filter.value)}
                            className="inline-flex h-9 items-center justify-center gap-2 rounded-full border px-3 text-xs font-medium whitespace-nowrap transition-colors ui-click"
                            style={{
                                borderColor: active ? "rgba(59,130,246,0.65)" : "var(--border)",
                                background: active ? "rgba(37,99,235,0.2)" : "var(--muted)",
                                color: active ? "#93c5fd" : "var(--foreground)",
                                boxShadow: active ? "0 0 0 1px rgba(59,130,246,0.14)" : undefined,
                            }}
                        >
                            {filter.label}
                            <span
                                className="inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[10px]"
                                style={{
                                    background: active ? "rgba(147,197,253,0.16)" : "color-mix(in srgb, var(--foreground) 8%, transparent)",
                                    color: active ? "#bfdbfe" : "inherit",
                                }}
                            >
                                {counts[filter.value]}
                            </span>
                        </button>
                    );
                })}
            </div>
            <span className="text-xs opacity-60 sm:shrink-0" aria-live="polite">
                Showing {filteredCount} of {totalCount}
            </span>
        </div>
    );
}
