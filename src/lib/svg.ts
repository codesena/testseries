/**
 * Keep stored SVGs self-contained and inert. SVGs are displayed as image data,
 * but rejecting active content and external references also prevents surprises
 * in browsers that handle SVG differently.
 */
export function isSafeSvgSource(svgSource: string): boolean {
    const svg = svgSource.trim();
    if (!svg || svg.length > 250_000 || !/<svg(?:\s|>)/i.test(svg)) return false;
    if (/<!DOCTYPE|<!ENTITY|<\s*(?:script|foreignObject|iframe|object|embed|audio|video)\b|\son[a-z\d_-]+\s*=/i.test(svg)) return false;
    if (/javascript\s*:|@import|url\(\s*(['"]?)(?!#)[^)]*\)/i.test(svg)) return false;

    const hrefMatches = svg.matchAll(/\b(?:xlink:)?href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi);
    for (const match of hrefMatches) {
        const reference = match[1] ?? match[2] ?? match[3] ?? "";
        if (reference && !reference.startsWith("#")) return false;
    }

    return true;
}

export function svgSourceToDataUrl(svgSource: string): string | null {
    const svg = svgSource.trim();
    if (!isSafeSvgSource(svg)) return null;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
