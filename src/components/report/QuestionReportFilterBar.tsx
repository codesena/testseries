"use client";

import { FilterChip, UiButton } from "@/components/ui";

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
        <div className="report-print-controls flex min-w-0 flex-col gap-2">
            {hasSubjectFilter && subjects ? (
                <div
                    className="flex min-w-0 max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap"
                    role="group"
                    aria-label="Filter report by subject"
                >
                    <FilterChip
                        label="All"
                        count={allSubjectsCount}
                        active={selectedSubject === "all"}
                        onClick={() => onSubjectChange?.("all")}
                    />
                    {subjects.map((subject) => (
                        <FilterChip
                            key={subject.name}
                            label={subject.name}
                            count={subject.count}
                            active={selectedSubject === subject.name}
                            onClick={() => onSubjectChange?.(subject.name)}
                        />
                    ))}
                </div>
            ) : null}

            <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div
                    className="flex min-w-0 max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap"
                    role="group"
                    aria-label="Filter report questions"
                >
                    {FILTERS.filter((filter) => filter.value !== "important" || counts.important !== undefined).map((filter) => (
                        <FilterChip
                            key={filter.value}
                            label={filter.label}
                            count={counts[filter.value] ?? 0}
                            active={value === filter.value}
                            tone={filter.value === "important" ? "warning" : "accent"}
                            title={filter.description}
                            onClick={() => onChange(filter.value as T)}
                        />
                    ))}
                </div>
                <div className="flex items-center justify-between gap-2 sm:shrink-0 sm:justify-end">
                    <span className="text-[11px] opacity-70" aria-live="polite">
                        Showing {filteredCount} of {totalCount}
                    </span>
                    {hasActiveFilters ? (
                        <UiButton
                            variant="ghost"
                            size="xs"
                            onClick={() => {
                                onChange("all" as T);
                                onSubjectChange?.("all");
                            }}
                        >
                            Reset
                        </UiButton>
                    ) : null}
                </div>
            </div>
        </div>
    );
}
