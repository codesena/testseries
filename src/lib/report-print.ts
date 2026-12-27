type MathJaxPrintWindow = Window & {
    MathJax?: {
        startup?: { promise?: Promise<unknown> };
        typesetPromise?: (elements?: Element[]) => Promise<unknown>;
    };
};

function forceEagerLoad(image: HTMLImageElement) {
    if (image.loading !== "eager") {
        image.loading = "eager";
    }
    if (!image.complete) {
        const src = image.getAttribute("src");
        if (src) {
            // Re-assigning src nudges mobile Safari/Chrome to fetch previously lazy-deferred images immediately.
            image.src = src;
        }
    }
}

function waitForImage(image: HTMLImageElement, signal: AbortSignal): Promise<void> {
    forceEagerLoad(image);

    const loaded = image.complete
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            image.addEventListener("load", () => resolve(), { once: true, signal });
            image.addEventListener("error", () => resolve(), { once: true, signal });
        });

    return loaded.then(async () => {
        if (typeof image.decode === "function") {
            try {
                await image.decode();
            } catch {
                // Mobile Safari / WebKit may reject decode() on inline data:image/svg+xml images even when rendered.
            }
        }
    });
}

async function waitForImages(images: HTMLImageElement[], timeoutMs: number): Promise<void> {
    if (images.length === 0) return;

    const controller = new AbortController();
    let timeoutId: number | undefined;
    const timeout = new Promise<void>((resolve) => {
        timeoutId = window.setTimeout(() => resolve(), timeoutMs);
    });

    try {
        await Promise.race([
            Promise.allSettled(images.map((image) => waitForImage(image, controller.signal))).then(() => undefined),
            timeout,
        ]);
    } finally {
        if (timeoutId != null) window.clearTimeout(timeoutId);
        controller.abort();
    }
}

function waitForLayout(): Promise<void> {
    return new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
}

/** Synchronously checks whether report images and fonts are already ready for immediate window.print(). */
export function areReportAssetsReady(rootSelector = ".report-print-root"): boolean {
    if (typeof document === "undefined") return false;
    const root = document.querySelector<HTMLElement>(rootSelector);
    if (!root) return false;

    const images = Array.from(root.querySelectorAll<HTMLImageElement>("img"));
    const allImagesComplete = images.every((img) => img.complete);
    const fontsReady = !document.fonts || document.fonts.status === "loaded";
    return allImagesComplete && fontsReady;
}

/** Eagerly triggers loading of report images in the background so tapping Export PDF can print synchronously on phones. */
export function preloadReportAssets(rootSelector = ".report-print-root"): void {
    if (typeof document === "undefined") return;
    const root = document.querySelector<HTMLElement>(rootSelector);
    if (!root) return;

    const images = Array.from(root.querySelectorAll<HTMLImageElement>("img"));
    for (const image of images) {
        forceEagerLoad(image);
    }
}

/** Swap dark-themed SVG <img> sources to their precomputed light variants before printing. */
export function applyLightSvgsForPrint(root?: ParentNode): void {
    if (typeof document === "undefined") return;
    const images = (root ?? document).querySelectorAll<HTMLImageElement>("img[data-svg-light-src]");
    for (const image of images) {
        const lightSrc = image.dataset.svgLightSrc;
        if (!lightSrc) continue;
        const currentSrc = image.getAttribute("src") ?? "";
        if (currentSrc !== lightSrc) {
            if (!image.dataset.svgScreenSrc) {
                image.dataset.svgScreenSrc = currentSrc;
            }
            image.src = lightSrc;
        }
    }
}

/** Restore screen-themed SVG <img> sources after the print dialog closes. */
export function restoreScreenSvgsAfterPrint(root?: ParentNode): void {
    if (typeof document === "undefined") return;
    const images = (root ?? document).querySelectorAll<HTMLImageElement>("img[data-svg-screen-src]");
    for (const image of images) {
        const screenSrc = image.dataset.svgScreenSrc;
        if (image.dataset.svgLightSrc && screenSrc) {
            image.src = screenSrc;
        }
        delete image.dataset.svgScreenSrc;
    }
}

/** Wait until report media, fonts, and math are ready for browser printing. Never blocks indefinitely on broken assets or SVG decode quirks. */
export async function prepareReportForPrint(rootSelector = ".report-print-root"): Promise<void> {
    const root = document.querySelector<HTMLElement>(rootSelector);
    if (!root) throw new Error("The report content is not ready to print.");

    applyLightSvgsForPrint(root);
    const images = Array.from(root.querySelectorAll<HTMLImageElement>("img"));
    await waitForImages(images, 12_000);

    try {
        if (document.fonts?.ready) {
            await Promise.race([
                document.fonts.ready,
                new Promise<void>((resolve) => window.setTimeout(resolve, 2_000)),
            ]);
        }
    } catch {
        // Proceed even if font loading fails.
    }

    try {
        const mathJax = (window as MathJaxPrintWindow).MathJax;
        if (mathJax?.startup?.promise) {
            await Promise.race([
                mathJax.startup.promise,
                new Promise<void>((resolve) => window.setTimeout(resolve, 3_000)),
            ]);
        }
        if (mathJax?.typesetPromise && !root.querySelector("mjx-container")) {
            await Promise.race([
                mathJax.typesetPromise([root]),
                new Promise<void>((resolve) => window.setTimeout(resolve, 4_000)),
            ]);
        }
    } catch {
        // Proceed with currently rendered math if MathJax re-typeset throws.
    }

    await waitForLayout();
}
