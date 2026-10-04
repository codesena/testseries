import Link from "next/link";

const sections = [
    { id: "candidates", label: "Candidates", href: "/admin" },
    { id: "consolidated", label: "Consolidated", href: "/admin/consolidated" },
    { id: "papers", label: "Papers", href: "/admin/papers" },
    { id: "issues", label: "Issues", href: "/admin/issues" },
] as const;

type AdminSection = (typeof sections)[number]["id"];

export function AdminNavigation({ active }: { active: AdminSection }) {
    return (
        <header
            className="sticky top-0 z-50 border-b backdrop-blur-md"
            style={{
                borderColor: "var(--border)",
                background: "color-mix(in srgb, var(--background) 90%, transparent)",
            }}
        >
            <div className="mx-auto max-w-5xl px-3 py-2 sm:px-4">
                <div
                    className="rounded-xl border px-3 py-2.5 sm:px-4"
                    style={{ borderColor: "var(--border)", background: "var(--card)" }}
                >
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                        <div className="flex min-w-0 items-center gap-2.5">
                            <div
                                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-xs font-semibold"
                                style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                aria-hidden="true"
                            >
                                A
                            </div>
                            <div className="min-w-0">
                                <div className="text-sm font-semibold leading-tight sm:text-base">Admin panel</div>
                                <div className="hidden text-[11px] leading-tight opacity-75 sm:block">
                                    Candidates, papers, reports, and issues
                                </div>
                            </div>
                        </div>

                        <nav
                            aria-label="Admin navigation"
                            className="flex min-w-0 flex-wrap items-center gap-1.5 sm:justify-end"
                        >
                            <Link
                                href="/"
                                className="inline-flex h-8 shrink-0 items-center justify-center rounded-full border px-3 text-xs ui-click"
                                style={{ borderColor: "var(--border)", background: "transparent" }}
                            >
                                Student home
                            </Link>
                            <span className="mx-0.5 hidden h-5 border-l sm:block" style={{ borderColor: "var(--border)" }} aria-hidden="true" />
                            {sections.map((section) => {
                                const isActive = section.id === active;
                                return (
                                    <Link
                                        key={section.id}
                                        href={section.href}
                                        aria-current={isActive ? "page" : undefined}
                                        className="inline-flex h-8 shrink-0 items-center justify-center rounded-full border px-3 text-xs font-medium transition-colors ui-click"
                                        style={isActive
                                            ? {
                                                borderColor: "rgba(59, 130, 246, 0.55)",
                                                background: "linear-gradient(135deg, rgba(37,99,235,0.96), rgba(14,165,233,0.9))",
                                                color: "#e0f2fe",
                                            }
                                            : {
                                                borderColor: "transparent",
                                                background: "transparent",
                                                color: "var(--foreground)",
                                                opacity: 0.82,
                                            }}
                                    >
                                        {section.label}
                                    </Link>
                                );
                            })}
                        </nav>
                    </div>
                </div>
            </div>
        </header>
    );
}
