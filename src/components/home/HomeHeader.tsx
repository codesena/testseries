"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { LogoutButton } from "@/components/LogoutButton";
import { ThemeIconToggle } from "@/components/home/ThemeIconToggle";
import { AutoHideStickyHeader } from "@/components/common/AutoHideStickyHeader";

type HomeHeaderProps = {
    isAdmin: boolean;
    userInitial: string;
    userName: string;
};

function sectionLinkStyle(active: boolean) {
    return active
        ? {
            borderColor: "rgba(59, 130, 246, 0.5)",
            background: "linear-gradient(135deg, rgba(37,99,235,0.95), rgba(14,165,233,0.9))",
            color: "#e0f2fe",
        }
        : { borderColor: "transparent", background: "transparent", color: "var(--foreground)", opacity: 0.78 };
}

export function HomeHeader({ isAdmin, userInitial, userName }: HomeHeaderProps) {
    const [isProfileOpen, setIsProfileOpen] = useState(false);
    const [activeSection, setActiveSection] = useState<"dashboard" | "history" | "tests">("dashboard");
    const profileRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        const onMouseDown = (event: MouseEvent) => {
            const target = event.target;
            if (!(target instanceof Node)) return;

            if (profileRef.current && !profileRef.current.contains(target)) {
                setIsProfileOpen(false);
            }
        };

        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                setIsProfileOpen(false);
            }
        };

        document.addEventListener("mousedown", onMouseDown);
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("mousedown", onMouseDown);
            document.removeEventListener("keydown", onKeyDown);
        };
    }, []);

    useEffect(() => {
        const sectionIds = ["dashboard", "tests", "history"] as const;
        const sections = sectionIds
            .map((id) => document.getElementById(id))
            .filter((el): el is HTMLElement => Boolean(el));

        if (!sections.length) return;

        const computeActiveSection = () => {
            let current: "dashboard" | "tests" | "history" = "dashboard";

            for (const section of sections) {
                if (section.getBoundingClientRect().top <= 180) {
                    current = section.id as "dashboard" | "tests" | "history";
                }
            }

            setActiveSection(current);
        };

        computeActiveSection();
        window.addEventListener("scroll", computeActiveSection, { passive: true });
        window.addEventListener("hashchange", computeActiveSection);

        return () => {
            window.removeEventListener("scroll", computeActiveSection);
            window.removeEventListener("hashchange", computeActiveSection);
        };
    }, []);

    return (
        <>
            <AutoHideStickyHeader
                style={{
                    borderColor: "var(--border)",
                    background: "color-mix(in srgb, var(--background) 88%, transparent)",
                }}
            >
                <div className="max-w-5xl mx-auto px-3 sm:px-4 py-1.5">
                    <div className="rounded-xl border px-3 py-2" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                        <div className="flex items-center justify-between gap-3">
                            <Link href="#dashboard" className="min-w-0 flex items-center gap-2 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50">
                                <div
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-full border text-[11px] font-semibold shrink-0"
                                    style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                    aria-hidden="true"
                                >
                                    J
                                </div>
                                <div className="min-w-0">
                                    <div className="text-sm sm:text-base font-semibold leading-none truncate">JEE Test Series</div>
                                    <div className="hidden sm:block text-[11px] leading-tight" style={{ color: "var(--foreground)", opacity: 0.8 }}>
                                        Practice. Analyze. Improve.
                                    </div>
                                </div>
                            </Link>

                            <nav aria-label="Dashboard navigation" className="hidden md:flex items-center gap-1">
                                <Link
                                    href="#dashboard"
                                    className="inline-flex items-center justify-center h-8 rounded-full border px-2.5 text-[11px] whitespace-nowrap ui-click"
                                    aria-current={activeSection === "dashboard" ? "location" : undefined}
                                    style={sectionLinkStyle(activeSection === "dashboard")}
                                >
                                    Dashboard
                                </Link>
                                <Link
                                    href="#tests"
                                    className="inline-flex items-center justify-center h-8 rounded-full border px-2.5 text-[11px] whitespace-nowrap ui-click"
                                    aria-current={activeSection === "tests" ? "location" : undefined}
                                    style={sectionLinkStyle(activeSection === "tests")}
                                >
                                    Papers
                                </Link>
                                <Link
                                    href="#history"
                                    className="inline-flex items-center justify-center h-8 rounded-full border px-2.5 text-[11px] whitespace-nowrap ui-click"
                                    aria-current={activeSection === "history" ? "location" : undefined}
                                    style={sectionLinkStyle(activeSection === "history")}
                                >
                                    History
                                </Link>
                                <Link
                                    href="/important"
                                    className="inline-flex items-center justify-center h-8 rounded-full border px-2.5 text-[11px] whitespace-nowrap ui-click"
                                    style={{ borderColor: "rgba(245, 158, 11, 0.45)", background: "rgba(245, 158, 11, 0.1)", color: "var(--foreground)" }}
                                >
                                    ★ Important
                                </Link>
                            </nav>

                            <div className="flex items-center gap-2 shrink-0">
                                <ThemeIconToggle />

                                {isAdmin ? (
                                    <Link
                                        href="/admin"
                                        className="inline-flex h-8 items-center justify-center rounded-full border px-2.5 text-[11px] font-medium whitespace-nowrap ui-click"
                                        style={{
                                            borderColor: "rgba(59, 130, 246, 0.5)",
                                            background: "linear-gradient(135deg, rgba(37,99,235,0.95), rgba(14,165,233,0.9))",
                                            color: "#e0f2fe",
                                        }}
                                    >
                                        <span className="sm:hidden">⇄ Admin</span>
                                        <span className="hidden sm:inline">⇄ Admin panel</span>
                                    </Link>
                                ) : null}

                                <div className="relative" ref={profileRef}>
                                    <button
                                        type="button"
                                        className="inline-flex items-center justify-center h-8 w-8 rounded-full border text-[11px] font-semibold ui-click"
                                        style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                        aria-label={`Open account menu for ${userName}`}
                                        aria-expanded={isProfileOpen}
                                        onClick={() => setIsProfileOpen((v) => !v)}
                                    >
                                        {userInitial}
                                    </button>
                                    {isProfileOpen ? (
                                        <div
                                            className="absolute right-0 mt-2 min-w-44 rounded-xl border p-1.5 flex flex-col gap-1.5 z-50 shadow-lg"
                                            style={{ borderColor: "var(--border)", background: "var(--card)" }}
                                        >
                                            <div className="px-2 py-1 text-xs opacity-70 truncate">{userName}</div>
                                            <Link
                                                href="/reset-password?from=student"
                                                className="inline-flex h-8 items-center rounded-lg px-3 text-sm ui-click"
                                                style={{ background: "transparent" }}
                                                onClick={() => setIsProfileOpen(false)}
                                            >
                                                Change password
                                            </Link>
                                            <LogoutButton />
                                        </div>
                                    ) : null}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </AutoHideStickyHeader>
            <nav
                className="fixed bottom-3 left-1/2 z-40 -translate-x-1/2 md:hidden"
                aria-label="Dashboard navigation"
                style={{ bottom: "calc(0.75rem + env(safe-area-inset-bottom))" }}
            >
                <div
                    className="flex items-center gap-0.5 rounded-full border p-1 shadow-lg"
                    style={{ borderColor: "var(--border)", background: "color-mix(in srgb, var(--card) 94%, transparent)" }}
                >
                    <Link
                        href="#dashboard"
                        aria-current={activeSection === "dashboard" ? "location" : undefined}
                        className="inline-flex h-9 min-w-0 items-center justify-center rounded-full border px-2.5 text-[11px] font-medium whitespace-nowrap ui-click"
                        style={sectionLinkStyle(activeSection === "dashboard")}
                    >
                        Home
                    </Link>
                    <Link
                        href="#tests"
                        aria-current={activeSection === "tests" ? "location" : undefined}
                        className="inline-flex h-9 min-w-0 items-center justify-center rounded-full border px-2.5 text-[11px] font-medium whitespace-nowrap ui-click"
                        style={sectionLinkStyle(activeSection === "tests")}
                    >
                        Papers
                    </Link>
                    <Link
                        href="#history"
                        aria-current={activeSection === "history" ? "location" : undefined}
                        className="inline-flex h-9 min-w-0 items-center justify-center rounded-full border px-2.5 text-[11px] font-medium whitespace-nowrap ui-click"
                        style={sectionLinkStyle(activeSection === "history")}
                    >
                        History
                    </Link>
                    <Link
                        href="/important"
                        className="inline-flex h-9 min-w-0 items-center justify-center rounded-full border px-2.5 text-[11px] font-medium whitespace-nowrap ui-click"
                        style={{ borderColor: "rgba(245, 158, 11, 0.45)", background: "rgba(245, 158, 11, 0.12)", color: "var(--foreground)" }}
                    >
                        ★ Important
                    </Link>
                </div>
            </nav>
        </>
    );
}
