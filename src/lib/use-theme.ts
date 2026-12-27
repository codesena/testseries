"use client";

import { useSyncExternalStore } from "react";
import { applyLightSvgsForPrint, restoreScreenSvgsAfterPrint } from "@/lib/report-print";
import type { SvgTheme } from "@/lib/svg";

const listeners = new Set<() => void>();
let cleanupSingleton: (() => void) | null = null;

function notifyListeners() {
    for (const listener of listeners) {
        listener();
    }
}

function getServerResolvedTheme(): SvgTheme {
    return "light";
}

function getClientResolvedTheme(): SvgTheme {
    const attr = document.documentElement.getAttribute("data-theme");
    if (attr === "dark" || attr === "light") return attr;
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function ensureSingletonListeners() {
    if (cleanupSingleton) return;

    const observer = new MutationObserver(notifyListeners);
    observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"],
    });

    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const handleMediaChange = () => notifyListeners();
    if (typeof mediaQuery.addEventListener === "function") {
        mediaQuery.addEventListener("change", handleMediaChange);
    } else if (typeof mediaQuery.addListener === "function") {
        mediaQuery.addListener(handleMediaChange);
    }

    const handleBeforePrint = () => applyLightSvgsForPrint();
    const handleAfterPrint = () => restoreScreenSvgsAfterPrint();
    window.addEventListener("beforeprint", handleBeforePrint);
    window.addEventListener("afterprint", handleAfterPrint);

    cleanupSingleton = () => {
        observer.disconnect();
        if (typeof mediaQuery.removeEventListener === "function") {
            mediaQuery.removeEventListener("change", handleMediaChange);
        } else if (typeof mediaQuery.removeListener === "function") {
            mediaQuery.removeListener(handleMediaChange);
        }
        window.removeEventListener("beforeprint", handleBeforePrint);
        window.removeEventListener("afterprint", handleAfterPrint);
        cleanupSingleton = null;
    };
}

function subscribeTheme(listener: () => void): () => void {
    listeners.add(listener);
    if (listeners.size === 1) {
        ensureSingletonListeners();
    }

    return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && cleanupSingleton) {
            cleanupSingleton();
        }
    };
}

export function useResolvedTheme(): SvgTheme {
    return useSyncExternalStore(
        subscribeTheme,
        getClientResolvedTheme,
        getServerResolvedTheme,
    );
}
