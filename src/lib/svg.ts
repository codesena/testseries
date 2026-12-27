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

export type SvgTheme = "light" | "dark";

function skipCssComment(css: string, start: number): number {
    const end = css.indexOf("*/", start + 2);
    return end === -1 ? css.length : end + 2;
}

function skipCssString(css: string, start: number): number {
    const quote = css[start];
    let i = start + 1;
    while (i < css.length) {
        if (css[i] === "\\") {
            i += 2;
            continue;
        }
        if (css[i] === quote) return i + 1;
        i += 1;
    }
    return css.length;
}

function splitTopLevelCommas(input: string): string[] {
    const parts: string[] = [];
    let parenDepth = 0;
    let start = 0;
    let i = 0;
    while (i < input.length) {
        const ch = input[i];
        if (ch === "/" && input[i + 1] === "*") {
            i = skipCssComment(input, i);
            continue;
        }
        if (ch === '"' || ch === "'") {
            i = skipCssString(input, i);
            continue;
        }
        if (ch === "(") parenDepth += 1;
        else if (ch === ")" && parenDepth > 0) parenDepth -= 1;
        else if (ch === "," && parenDepth === 0) {
            parts.push(input.slice(start, i));
            start = i + 1;
        }
        i += 1;
    }
    parts.push(input.slice(start));
    return parts;
}

function stripPrefersColorSchemeClause(branch: string): string {
    return branch
        .replace(/\s*\band\s*\(\s*prefers-color-scheme\s*:\s*(?:dark|light)\s*\)/gi, "")
        .replace(/\(\s*prefers-color-scheme\s*:\s*(?:dark|light)\s*\)\s*\band\b\s*/gi, "")
        .replace(/\(\s*prefers-color-scheme\s*:\s*(?:dark|light)\s*\)/gi, "")
        .replace(/^(?:not|only)\s+/i, "")
        .trim();
}

function evaluateMediaPrelude(
    prelude: string,
    theme: SvgTheme,
): { mode: "unconditional" | "drop" } | { mode: "keep"; prelude: string } {
    const branches = splitTopLevelCommas(prelude);
    const remaining: string[] = [];

    for (const rawBranch of branches) {
        const branch = rawBranch.trim();
        if (!branch) continue;
        if (!/prefers-color-scheme/i.test(branch)) {
            remaining.push(branch);
            continue;
        }

        const schemeMatch = branch.match(/\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)/i);
        if (!schemeMatch) {
            remaining.push(branch);
            continue;
        }

        const isNegated = /^not\b/i.test(branch);
        const schemeMatches = schemeMatch[1].toLowerCase() === theme;

        if (isNegated) {
            if (!schemeMatches) {
                return { mode: "unconditional" };
            }
            const stripped = stripPrefersColorSchemeClause(branch);
            if (stripped && !/^(?:all|screen)$/i.test(stripped)) {
                remaining.push(`not ${stripped}`);
            }
            continue;
        }

        if (!schemeMatches) {
            continue;
        }

        const stripped = stripPrefersColorSchemeClause(branch);
        if (!stripped || /^(?:all|screen)$/i.test(stripped)) {
            return { mode: "unconditional" };
        }
        remaining.push(stripped);
    }

    if (remaining.length === 0) return { mode: "drop" };
    return { mode: "keep", prelude: remaining.join(", ") };
}

function resolveCssForTheme(css: string, theme: SvgTheme): string {
    let out = "";
    let i = 0;

    while (i < css.length) {
        const ch = css[i];
        if (ch === "/" && css[i + 1] === "*") {
            const end = skipCssComment(css, i);
            out += css.slice(i, end);
            i = end;
            continue;
        }
        if (ch === '"' || ch === "'") {
            const end = skipCssString(css, i);
            out += css.slice(i, end);
            i = end;
            continue;
        }

        if (
            ch === "@"
            && css.slice(i, i + 6).toLowerCase() === "@media"
            && (i === 0 || !/[a-z0-9_-]/i.test(css[i - 1]))
            && i + 6 < css.length
            && /[\s(]/.test(css[i + 6])
        ) {
            let j = i + 6;
            while (j < css.length && css[j] !== "{") {
                if (css[j] === "/" && css[j + 1] === "*") {
                    j = skipCssComment(css, j);
                    continue;
                }
                if (css[j] === '"' || css[j] === "'") {
                    j = skipCssString(css, j);
                    continue;
                }
                j += 1;
            }
            if (j >= css.length) {
                out += css.slice(i);
                break;
            }

            const rawPrelude = css.slice(i + 6, j);
            let depth = 1;
            let k = j + 1;
            while (k < css.length && depth > 0) {
                if (css[k] === "/" && css[k + 1] === "*") {
                    k = skipCssComment(css, k);
                    continue;
                }
                if (css[k] === '"' || css[k] === "'") {
                    k = skipCssString(css, k);
                    continue;
                }
                if (css[k] === "{") depth += 1;
                else if (css[k] === "}") depth -= 1;
                k += 1;
            }
            if (depth !== 0) {
                out += css.slice(i);
                break;
            }

            const inner = css.slice(j + 1, k - 1);
            const resolvedInner = resolveCssForTheme(inner, theme);

            if (!/prefers-color-scheme/i.test(rawPrelude)) {
                out += `@media${rawPrelude}{${resolvedInner}}`;
            } else {
                const evaluation = evaluateMediaPrelude(rawPrelude, theme);
                if (evaluation.mode === "unconditional") {
                    out += resolvedInner;
                } else if (evaluation.mode === "keep") {
                    out += `@media ${evaluation.prelude} {${resolvedInner}}`;
                }
            }

            i = k;
            continue;
        }

        out += ch;
        i += 1;
    }

    return out;
}

/**
 * Resolve prefers-color-scheme media rules and currentColor/light-dark() inside
 * an SVG to match the app's active theme instead of the OS preference.
 */
export function resolveSvgForTheme(svgSource: string, theme: SvgTheme): string {
    if (!/prefers-color-scheme|currentColor|light-dark\s*\(/i.test(svgSource)) {
        return svgSource;
    }

    let resolved = svgSource.replace(
        /<style([^>]*)>([\s\S]*?)<\/style>/gi,
        (fullMatch, attrs: string, body: string) => {
            if (!/prefers-color-scheme/i.test(body)) return fullMatch;
            const cdataMatch = body.match(/^(\s*<!\[CDATA\[)([\s\S]*?)(\]\]>\s*)$/);
            if (cdataMatch) {
                const updatedCss = resolveCssForTheme(cdataMatch[2], theme);
                return `<style${attrs}>${cdataMatch[1]}${updatedCss}${cdataMatch[3]}</style>`;
            }
            return `<style${attrs}>${resolveCssForTheme(body, theme)}</style>`;
        },
    );

    if (/currentColor|light-dark\s*\(/i.test(resolved)) {
        const textColor = theme === "dark" ? "#e2e8f0" : "#0f172a";
        const injectedStyle = `<style data-app-svg-theme="">:root,svg{color:${textColor};color-scheme:${theme};}</style>`;
        resolved = resolved.replace(
            /<svg\b(?:"[^"]*"|'[^']*'|[^>])*>/i,
            (openTag) => (openTag.endsWith("/>") ? openTag : `${openTag}${injectedStyle}`),
        );
    }

    return resolved;
}

export function svgSourceToDataUrl(svgSource: string, theme?: SvgTheme): string | null {
    const svg = svgSource.trim();
    if (!isSafeSvgSource(svg)) return null;
    const resolved = theme ? resolveSvgForTheme(svg, theme) : svg;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(resolved)}`;
}

/** Validate SVG source fields stored in either array or keyed option JSON. */
export function areOptionSvgSourcesSafe(options: unknown): boolean {
    let value = options;
    if (typeof value === "string") {
        try {
            value = JSON.parse(value);
        } catch {
            return true;
        }
    }

    const rows = Array.isArray(value)
        ? value
        : value && typeof value === "object"
            ? Object.values(value as Record<string, unknown>)
            : [];

    return rows.every((row) => {
        if (!row || typeof row !== "object") return true;
        const imageSvg = (row as Record<string, unknown>).imageSvg;
        return imageSvg == null || (typeof imageSvg === "string" && isSafeSvgSource(imageSvg));
    });
}

export function svgSourceFromAsset(value: unknown): string | null {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const source = (value as Record<string, unknown>).imageSvg;
    return typeof source === "string" && isSafeSvgSource(source) ? source : null;
}
