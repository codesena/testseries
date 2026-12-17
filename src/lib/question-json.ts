import { isSafeSvgSource } from "@/lib/svg";

export function stripCodeFences(raw: string): string {
    const trimmed = raw.trim();
    const fenceMatch = trimmed.match(/^```(?:[a-z0-9_-]+)?\s*\r?\n([\s\S]*?)\r?\n```$/i);
    return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

export function extractSvgMarkup(raw: string): string | null {
    const cleaned = stripCodeFences(raw);
    if (!cleaned) return null;
    const svgMatch = cleaned.match(/<svg\b[\s\S]*<\/svg>/i);
    return svgMatch ? svgMatch[0].trim() : cleaned;
}

export function validateSvgOrError(svgMarkup: string): string | null {
    if (!svgMarkup.trim()) return "Clipboard or input is empty.";
    if (svgMarkup.length > 250_000) return "SVG exceeds the 250 KB limit.";
    if (!isSafeSvgSource(svgMarkup)) {
        return "SVG must be a valid self-contained <svg>…</svg> without scripts or external references.";
    }
    return null;
}

export function formatSvgByteSize(svg: string | null | undefined): string {
    if (!svg) return "0 KB";
    const kb = new TextEncoder().encode(svg).length / 1024;
    return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
}

export function injectQuestionSvgIntoJson(
    rawJson: string,
    svgMarkup: string | null,
): { ok: true; nextRaw: string } | { ok: false; error: string } {
    let parsed: unknown;
    try {
        parsed = JSON.parse(stripCodeFences(rawJson));
    } catch {
        return { ok: false, error: "Invalid JSON. Fix JSON syntax before inserting SVG." };
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { ok: false, error: "Question JSON must be a JSON object." };
    }

    if (svgMarkup !== null) {
        const svgErr = validateSvgOrError(svgMarkup);
        if (svgErr) return { ok: false, error: svgErr };
    }

    const next = { ...(parsed as Record<string, unknown>), imageSvg: svgMarkup };
    return { ok: true, nextRaw: JSON.stringify(next, null, 2) };
}

export function injectOptionSvgIntoJson(
    rawJson: string,
    optionKey: string,
    svgMarkup: string | null,
): { ok: true; nextRaw: string } | { ok: false; error: string } {
    let parsed: unknown;
    try {
        parsed = JSON.parse(stripCodeFences(rawJson));
    } catch {
        return { ok: false, error: "Invalid JSON. Fix JSON syntax before inserting SVG." };
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { ok: false, error: "Question JSON must be a JSON object." };
    }

    if (svgMarkup !== null) {
        const svgErr = validateSvgOrError(svgMarkup);
        if (svgErr) return { ok: false, error: svgErr };
    }

    const payload = { ...(parsed as Record<string, unknown>) };
    const rawOptions = payload.options;

    if (Array.isArray(rawOptions)) {
        let found = false;
        const nextOptions = rawOptions.map((item) => {
            if (!item || typeof item !== "object") return item;
            const record = item as Record<string, unknown>;
            const key = typeof record.key === "string"
                ? record.key
                : typeof record.optionKey === "string"
                    ? record.optionKey
                    : "";
            if (key !== optionKey) return item;
            found = true;
            return { ...record, imageSvg: svgMarkup };
        });
        if (!found) {
            nextOptions.push({ key: optionKey, text: "", imageSvg: svgMarkup });
        }
        payload.options = nextOptions;
        return { ok: true, nextRaw: JSON.stringify(payload, null, 2) };
    }

    if (rawOptions && typeof rawOptions === "object") {
        const obj = { ...(rawOptions as Record<string, unknown>) };
        const existing = obj[optionKey];
        if (typeof existing === "string") {
            obj[optionKey] = { text: existing, imageSvg: svgMarkup };
        } else if (existing && typeof existing === "object") {
            obj[optionKey] = { ...(existing as Record<string, unknown>), imageSvg: svgMarkup };
        } else {
            obj[optionKey] = { text: "", imageSvg: svgMarkup };
        }
        payload.options = obj;
        return { ok: true, nextRaw: JSON.stringify(payload, null, 2) };
    }

    payload.options = [
        { key: "A", text: "", imageSvg: optionKey === "A" ? svgMarkup : null },
        { key: "B", text: "", imageSvg: optionKey === "B" ? svgMarkup : null },
        { key: "C", text: "", imageSvg: optionKey === "C" ? svgMarkup : null },
        { key: "D", text: "", imageSvg: optionKey === "D" ? svgMarkup : null },
    ];
    return { ok: true, nextRaw: JSON.stringify(payload, null, 2) };
}

export function cleanEditableQuestionJson(question: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {
        subjectId: question.subjectId,
        topicName: question.topicName,
        questionText: question.questionText,
        imageSvg: question.imageSvg ?? null,
    };

    // Preserve legacy imageUrls only when present on older papers.
    if (Array.isArray(question.imageUrls) && question.imageUrls.length > 0) {
        out.imageUrls = question.imageUrls;
    }

    out.options = question.options;
    out.correctAnswer = question.correctAnswer;
    out.markingSchemeType = question.markingSchemeType;
    if (question.difficultyRank != null) {
        out.difficultyRank = question.difficultyRank;
    }
    return out;
}
