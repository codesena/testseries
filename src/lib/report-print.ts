type MathJaxPrintWindow = Window & {
    MathJax?: {
        startup?: { promise?: Promise<unknown> };
        typesetPromise?: (elements?: Element[]) => Promise<unknown>;
    };
};

function waitForImage(image: HTMLImageElement, signal: AbortSignal): Promise<void> {
    image.loading = "eager";

    const loaded = image.complete
        ? image.naturalWidth > 0
            ? Promise.resolve()
            : Promise.reject(new Error("A report image could not be loaded."))
        : new Promise<void>((resolve, reject) => {
            image.addEventListener("load", () => resolve(), { once: true, signal });
            image.addEventListener("error", () => reject(new Error("A report image could not be loaded.")), { once: true, signal });
        });

    return loaded.then(async () => {
        if (typeof image.decode === "function") await image.decode();
    });
}

async function waitForImages(images: HTMLImageElement[], timeoutMs: number): Promise<void> {
    const controller = new AbortController();
    let timeoutId: number | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timeoutId = window.setTimeout(
            () => reject(new Error("Report images took too long to load.")),
            timeoutMs,
        );
    });

    try {
        await Promise.race([
            Promise.all(images.map((image) => waitForImage(image, controller.signal))).then(() => undefined),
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

/** Wait until report media, fonts, and math are ready for browser printing. */
export async function prepareReportForPrint(rootSelector = ".report-print-root"): Promise<void> {
    const root = document.querySelector<HTMLElement>(rootSelector);
    if (!root) throw new Error("The report content is not ready to print.");

    const images = Array.from(root.querySelectorAll<HTMLImageElement>("img"));
    await waitForImages(images, 60_000);
    await document.fonts?.ready;

    const mathJax = (window as MathJaxPrintWindow).MathJax;
    await mathJax?.startup?.promise;
    if (mathJax?.typesetPromise) await mathJax.typesetPromise([root]);

    await waitForLayout();
}
