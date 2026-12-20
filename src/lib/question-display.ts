export type NormalizedQuestionOption = {
    key: string;
    text: string;
    imageUrl: string | null;
    imageSvg: string | null;
};

export function normalizeDisplayText(value: string): string {
    let s = value.trim();

    // Common CSV/Notion artifacts
    if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
        s = s.slice(1, -1).trim();
    }

    // Convert control characters (often introduced by bad JSON-escape parsing like \t or \f)
    // back into literal backslash sequences so MathJax sees \tan / \frac instead of tabs/formfeeds.
    s = s.replace(/\u000c/g, "\\f"); // form feed
    s = s.replace(/\t/g, "\\t");
    s = s.replace(/\\n(?=[A-Z0-9([\[]|$)/g, "\n");

    // Minimal unescape for leftover artifacts (avoid \n -> newline, which can break LaTeX like \nu)
    s = s.replace(/\\\"/g, '"');
    s = s.replace(/\\'/g, "'");

    // If LaTeX delimiters are unbalanced, escape $ to avoid MathJax "Math input error".
    const dollarCount = (s.match(/\$/g) ?? []).length;
    if (dollarCount % 2 === 1) {
        s = s.replace(/\$/g, "\\$");
    }

    return s.trim();
}

export function normalizeMaybeText(value: unknown): string {
    return typeof value === "string" ? normalizeDisplayText(value) : "";
}

export function coerceQuestionOptions(value: unknown): NormalizedQuestionOption[] {
    let parsed = value;

    if (typeof parsed === "string") {
        try {
            parsed = JSON.parse(parsed);
        } catch {
            return [];
        }
    }

    if (Array.isArray(parsed)) {
        const out: NormalizedQuestionOption[] = [];
        for (const item of parsed) {
            if (!item || typeof item !== "object") continue;
            const maybeKey = (item as { key?: unknown }).key;
            if (typeof maybeKey !== "string") continue;
            const maybeText = (item as { text?: unknown }).text;
            const maybeImageUrl = (item as { imageUrl?: unknown }).imageUrl;
            const maybeImageSvg = (item as { imageSvg?: unknown }).imageSvg;
            out.push({
                key: maybeKey,
                text: normalizeMaybeText(maybeText),
                imageUrl: typeof maybeImageUrl === "string" ? maybeImageUrl.trim() : null,
                imageSvg: typeof maybeImageSvg === "string" ? maybeImageSvg : null,
            });
        }
        return out;
    }

    if (parsed && typeof parsed === "object") {
        return Object.entries(parsed as Record<string, unknown>).map(([key, raw]) => {
            if (typeof raw === "string") {
                return { key, text: normalizeDisplayText(raw), imageUrl: null, imageSvg: null };
            }

            if (raw && typeof raw === "object") {
                const maybeText = (raw as { text?: unknown }).text;
                const maybeImageUrl = (raw as { imageUrl?: unknown }).imageUrl;
                const maybeImageSvg = (raw as { imageSvg?: unknown }).imageSvg;
                return {
                    key,
                    text: normalizeMaybeText(maybeText),
                    imageUrl: typeof maybeImageUrl === "string" ? maybeImageUrl.trim() : null,
                    imageSvg: typeof maybeImageSvg === "string" ? maybeImageSvg : null,
                };
            }

            return { key, text: "", imageUrl: null, imageSvg: null };
        });
    }

    return [];
}
