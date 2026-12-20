"use client";

import { useEffect } from "react";
import { SurfaceCard, UiButton, UiLinkButton } from "@/components/ui";

const AUTO_RELOAD_KEY = "jee_deploy_auto_reload_at";
const AUTO_RELOAD_COOLDOWN_MS = 15_000;

export default function Error({
    error,
    unstable_retry,
}: {
    error: Error & { digest?: string };
    unstable_retry: () => void;
}) {
    useEffect(() => {
        console.error(error);

        // During a rolling deployment, an open PWA/tab can hit a transient version-skew
        // or cold-start error. Auto-reload once (with a cooldown to prevent loops).
        try {
            const lastRaw = window.sessionStorage.getItem(AUTO_RELOAD_KEY);
            const last = lastRaw ? Number(lastRaw) : 0;
            if (!last || Number.isNaN(last) || Date.now() - last > AUTO_RELOAD_COOLDOWN_MS) {
                window.sessionStorage.setItem(AUTO_RELOAD_KEY, String(Date.now()));
                window.location.reload();
            }
        } catch {
            // sessionStorage unavailable (e.g. restricted private mode); leave manual buttons visible.
        }
    }, [error]);

    return (
        <div className="min-h-screen flex items-center justify-center px-4 py-10">
            <SurfaceCard padding="lg" className="w-full max-w-md text-center">
                <div
                    className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-full border text-lg"
                    style={{
                        borderColor: "rgba(245, 158, 11, 0.5)",
                        background: "rgba(245, 158, 11, 0.12)",
                    }}
                    aria-hidden="true"
                >
                    !
                </div>
                <h1 className="mt-3 text-lg font-semibold sm:text-xl">
                    This page couldn’t load
                </h1>
                <p className="mt-1.5 text-xs leading-relaxed opacity-75 sm:text-sm">
                    A temporary server error occurred. Try again or reload the page.
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                    <UiButton
                        variant="primary"
                        size="md"
                        onClick={() => unstable_retry()}
                    >
                        Try again
                    </UiButton>
                    <UiButton
                        variant="secondary"
                        size="md"
                        onClick={() => window.location.reload()}
                    >
                        Reload page
                    </UiButton>
                    <UiLinkButton href="/" variant="ghost" size="md">
                        Home
                    </UiLinkButton>
                </div>
                {error.digest ? (
                    <div className="mt-5 font-mono text-[11px] opacity-50">
                        Error ref: {error.digest}
                    </div>
                ) : null}
            </SurfaceCard>
        </div>
    );
}
