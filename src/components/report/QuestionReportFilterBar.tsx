"use client";

export type QuestionFilterValue = "all" | "incorrect" | "unattempted" | "over4" | "incorrect-over4";
export type ReportQuestionFilterValue = QuestionFilterValue | "important";

export type SubjectFilterOption = {
    name: string;
    count: number;
};

type QuestionReportFilterBarProps<T extends ReportQuestionFilterValue = QuestionFilterValue> = {
    value: T;
    onChange: (value: T) => void;
    filteredCount: number;
    counts: Record<QuestionFilterValue, number> & { important?: number };
    totalPaperCount?: number;
    subjects?: SubjectFilterOption[];
    selectedSubject?: string;
    onSubjectChange?: (subject: string) => void;
};

const FILTERS: Array<{ value: ReportQuestionFilterValue; label: string; description: string }> = [
    { value: "all", label: "All", description: "Show all questions" },
    { value: "incorrect", label: "Incorrect", description: "Show incorrectly attempted questions" },
    { value: "unattempted", label: "Unattempted", description: "Show questions that were not attempted" },
    { value: "over4", label: "> 4 min", description: "Show questions taking more than four minutes" },
    { value: "incorrect-over4", label: "Incorrect + > 4 min", description: "Show incorrectly attempted questions taking more than four minutes" },
    { value: "important", label: "★ Important", description: "Show questions marked as important" },
];

export function QuestionReportFilterBar<T extends ReportQuestionFilterValue = QuestionFilterValue>({
    value,
    onChange,
    filteredCount,
    counts,
    totalPaperCount,
    subjects,
    selectedSubject = "all",
    onSubjectChange,
}: QuestionReportFilterBarProps<T>) {
    const totalCount = totalPaperCount ?? counts.all;
    const hasSubjectFilter = Boolean(subjects && subjects.length > 0 && onSubjectChange);
    const hasActiveFilters = value !== "all" || (hasSubjectFilter && selectedSubject !== "all");
    const allSubjectsCount = subjects ? subjects.reduce((sum, item) => sum + item.count, 0) : totalCount;

    return (
        <div className="report-print-controls flex min-w-0 flex-col gap-2.5">
            {hasSubjectFilter && subjects ? (
                <div className="flex min-w-0 flex-wrap items-center gap-2" role="group" aria-label="Filter report by subject">
                    <button
                        type="button"
                        aria-pressed={selectedSubject === "all"}
                        onClick={() => onSubjectChange?.("all")}
                        className="inline-flex h-8 items-center justify-center gap-1.5 rounded-full border px-3 text-xs font-medium whitespace-nowrap transition-colors ui-click"
                        style={selectedSubject === "all"
                            ? {
                                borderColor: "rgba(59,130,246,0.65)",
                                background: "linear-gradient(135deg, rgba(37,99,235,0.95), rgba(14,165,233,0.9))",
                                color: "#e0f2fe",
                            }
                            : {
                                borderColor: "var(--border)",
                                background: "var(--muted)",
                                color: "var(--foreground)",
                            }}
                    >
                        All subjects
                        <span
                            className="inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[10px]"
                            style={{
                                background: selectedSubject === "all"
                                    ? "rgba(255,255,255,0.2)"
                                    : "color-mix(in srgb, var(--foreground) 8%, transparent)",
                            }}
                        >
                            {allSubjectsCount}
                        </span>
                    </button>
                    {subjects.map((subject) => {
                        const active = selectedSubject === subject.name;
                        return (
                            <button
                                key={subject.name}
                                type="button"
                                aria-pressed={active}
                                onClick={() => onSubjectChange?.(subject.name)}
                                className="inline-flex h-8 items-center justify-center gap-1.5 rounded-full border px-3 text-xs font-medium whitespace-nowrap transition-colors ui-click"
                                style={active
                                    ? {
                                        borderColor: "rgba(59,130,246,0.65)",
                                        background: "linear-gradient(135deg, rgba(37,99,235,0.95), rgba(14,165,233,0.9))",
                                        color: "#e0f2fe",
                                    }
                                    : {
                                        borderColor: "var(--border)",
                                        background: "var(--muted)",
                                        color: "var(--foreground)",
                                    }}
                            >
                                {subject.name}
                                <span
                                    className="inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[10px]"
                                    style={{
                                        background: active
                                            ? "rgba(255,255,255,0.2)"
                                            : "color-mix(in srgb, var(--foreground) 8%, transparent)",
                                    }}
                                >
                                    {subject.count}
                                </span>
                            </button>
                        );
                    })}
                </div>
            ) : null}

            <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-wrap gap-2" role="group" aria-label="Filter report questions">
                    {FILTERS.filter((filter) => filter.value !== "important" || counts.important !== undefined).map((filter) => {
                        const active = value === filter.value;
                        const isImportant = filter.value === "important";
                        return (
                            <button
                                key={filter.value}
                                type="button"
                                aria-pressed={active}
                                title={filter.description}
                                onClick={() => onChange(filter.value as T)}
                                className="inline-flex h-8 items-center justify-center gap-1.5 rounded-full border px-3 text-xs font-medium whitespace-nowrap transition-colors ui-click"
                                style={isImportant
                                    ? {
                                        borderColor: active ? "rgba(245,158,11,0.75)" : "rgba(245,158,11,0.35)",
                                        background: active ? "rgba(245,158,11,0.2)" : "var(--muted)",
                                        color: active ? "#fbbf24" : "var(--foreground)",
                                        boxShadow: active ? "0 0 0 1px rgba(245,158,11,0.16)" : undefined,
                                    }
                                    : {
                                        borderColor: active ? "rgba(59,130,246,0.65)" : "var(--border)",
                                        background: active ? "rgba(37,99,235,0.2)" : "var(--muted)",
                                        color: active ? "#93c5fd" : "var(--foreground)",
                                        boxShadow: active ? "0 0 0 1px rgba(59,130,246,0.14)" : undefined,
                                    }}
                            >
                                {filter.label}
                                <span
                                    className="inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[10px]"
                                    style={isImportant
                                        ? {
                                            background: active ? "rgba(251,191,36,0.2)" : "color-mix(in srgb, var(--foreground) 8%, transparent)",
                                            color: active ? "#fde68a" : "inherit",
                                        }
                                        : {
                                            background: active ? "rgba(147,197,253,0.16)" : "color-mix(in srgb, var(--foreground) 8%, transparent)",
                                            color: active ? "#bfdbfe" : "inherit",
                                        }}
                                >
                                    {counts[filter.value] ?? 0}
                                </span>
                            </button>
                        );
                    })}
                </div>
                <div className="flex items-center gap-2 sm:shrink-0">
                    <span className="text-xs opacity-65" aria-live="polite">
                        Showing {filteredCount} of {totalCount}
                    </span>
                    {hasActiveFilters ? (
                        <button
                            type="button"
                                onClick={() => {
                                    onChange("all" as T);
                                    onSubjectChange?.("all");
                                }}
                            className="inline-flex h-7 items-center justify-center rounded-full border px-2.5 text-[11px] ui-click"
                            style={{ borderColor: "var(--border)", background: "transparent" }}
                        >
                            Reset
                        </button>
                    ) : null}
                </div>
            </div>
        </div>
    );
}
