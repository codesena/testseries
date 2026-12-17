"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { LogoutButton } from "@/components/LogoutButton";
import { ThemeIconToggle } from "@/components/home/ThemeIconToggle";

export function AdminHeaderControls() {
    const [open, setOpen] = useState(false);
    const menuRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        const onMouseDown = (event: MouseEvent) => {
            if (menuRef.current && event.target instanceof Node && !menuRef.current.contains(event.target)) {
                setOpen(false);
            }
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") setOpen(false);
        };
        document.addEventListener("mousedown", onMouseDown);
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("mousedown", onMouseDown);
            document.removeEventListener("keydown", onKeyDown);
        };
    }, []);

    return (
        <div className="flex items-center gap-1.5 shrink-0">
            <ThemeIconToggle />
            <div className="relative" ref={menuRef}>
                <button
                    type="button"
                    className="inline-flex h-8 items-center justify-center rounded-full border px-2.5 text-xs font-medium whitespace-nowrap ui-click"
                    style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                    aria-label="Open admin account menu"
                    aria-expanded={open}
                    onClick={() => setOpen((prev) => !prev)}
                >
                    Account ▾
                </button>
                {open ? (
                    <div
                        className="absolute right-0 mt-2 min-w-44 rounded-xl border p-1.5 flex flex-col gap-1.5 z-50 shadow-lg"
                        style={{ borderColor: "var(--border)", background: "var(--card)" }}
                    >
                        <Link
                            href="/?view=student"
                            className="inline-flex h-8 items-center rounded-lg px-3 text-sm ui-click"
                            style={{ background: "transparent" }}
                            onClick={() => setOpen(false)}
                        >
                            ⇄ Student view
                        </Link>
                        <Link
                            href="/reset-password?from=admin"
                            className="inline-flex h-8 items-center rounded-lg px-3 text-sm ui-click"
                            style={{ background: "transparent" }}
                            onClick={() => setOpen(false)}
                        >
                            Change password
                        </Link>
                        <LogoutButton />
                    </div>
                ) : null}
            </div>
        </div>
    );
}
