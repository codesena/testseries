"use client";

import { SearchField, SelectField, UiButton, UiLinkButton } from "@/components/ui";

type TestsFilterFormProps = {
    rawQ: string;
    rawStatus: string;
    rawFormat: string;
    isStudentViewForAdmin?: boolean;
    resetHref?: string;
};

export function TestsFilterForm({
    rawQ,
    rawStatus,
    rawFormat,
    isStudentViewForAdmin = false,
    resetHref = "/#tests",
}: TestsFilterFormProps) {
    const submitFromSelect = (el: HTMLSelectElement) => {
        el.form?.requestSubmit();
    };

    const hasActiveFilters =
        rawQ.trim().length > 0 || rawStatus !== "all" || rawFormat !== "all";

    return (
        <form
            className="mt-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_150px_150px_auto]"
            method="GET"
            action="/"
        >
            {isStudentViewForAdmin ? (
                <input type="hidden" name="view" value="student" />
            ) : null}

            <SearchField
                name="q"
                defaultValue={rawQ}
                placeholder="Search papers by title…"
                aria-label="Search papers by title"
            />

            <SelectField
                name="status"
                defaultValue={rawStatus}
                aria-label="Filter papers by status"
                onChange={(e) => submitFromSelect(e.currentTarget)}
            >
                <option value="all">All status</option>
                <option value="attempted">Attempted</option>
                <option value="unattempted">Unattempted</option>
            </SelectField>

            <SelectField
                name="format"
                defaultValue={rawFormat}
                aria-label="Filter papers by format"
                onChange={(e) => submitFromSelect(e.currentTarget)}
            >
                <option value="all">All formats</option>
                <option value="main">JEE Main</option>
                <option value="advanced">JEE Advanced</option>
            </SelectField>

            <div className="flex items-center gap-2">
                <UiButton
                    type="submit"
                    variant="secondary"
                    size="md"
                    className="flex-1 sm:flex-none"
                >
                    Search
                </UiButton>
                {hasActiveFilters ? (
                    <UiLinkButton href={resetHref} variant="ghost" size="md">
                        Reset
                    </UiLinkButton>
                ) : null}
            </div>
        </form>
    );
}
