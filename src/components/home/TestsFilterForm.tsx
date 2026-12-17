"use client";

import Link from "next/link";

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
            className="mt-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_155px_155px_auto]"
            method="GET"
            action="/"
        >
            {isStudentViewForAdmin ? (
                <input type="hidden" name="view" value="student" />
            ) : null}

            <input
                name="q"
                type="search"
                defaultValue={rawQ}
                placeholder="Search papers by title…"
                className="h-10 rounded-full border px-4 bg-transparent ui-field text-sm"
                style={{ borderColor: "var(--border)" }}
            />

            <div className="relative">
                <select
                    name="status"
                    defaultValue={rawStatus}
                    className="h-10 w-full rounded-full border pl-4 pr-10 bg-transparent ui-field text-sm appearance-none"
                    style={{ borderColor: "var(--border)" }}
                    onChange={(e) => submitFromSelect(e.currentTarget)}
                >
                    <option value="all">All status</option>
                    <option value="attempted">Attempted</option>
                    <option value="unattempted">Unattempted</option>
                </select>
                <span className="pointer-events-none absolute inset-y-0 right-3.5 inline-flex items-center" style={{ color: "var(--foreground)", opacity: 0.75 }} aria-hidden>
                    <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M6 8l4 4 4-4" />
                    </svg>
                </span>
            </div>

            <div className="relative">
                <select
                    name="format"
                    defaultValue={rawFormat}
                    className="h-10 w-full rounded-full border pl-4 pr-10 bg-transparent ui-field text-sm appearance-none"
                    style={{ borderColor: "var(--border)" }}
                    onChange={(e) => submitFromSelect(e.currentTarget)}
                >
                    <option value="all">All formats</option>
                    <option value="main">JEE Main</option>
                    <option value="advanced">JEE Advanced</option>
                </select>
                <span className="pointer-events-none absolute inset-y-0 right-3.5 inline-flex items-center" style={{ color: "var(--foreground)", opacity: 0.75 }} aria-hidden>
                    <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M6 8l4 4 4-4" />
                    </svg>
                </span>
            </div>

            <div className="flex items-center gap-2">
                <button
                    type="submit"
                    className="inline-flex h-10 flex-1 sm:flex-none items-center justify-center rounded-full border px-4 text-xs font-medium whitespace-nowrap ui-click"
                    style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                >
                    Search
                </button>
                {hasActiveFilters ? (
                    <Link
                        href={resetHref}
                        className="inline-flex h-10 items-center justify-center rounded-full border px-3.5 text-xs whitespace-nowrap ui-click"
                        style={{ borderColor: "var(--border)", background: "transparent" }}
                    >
                        Reset
                    </Link>
                ) : null}
            </div>
        </form>
    );
}
