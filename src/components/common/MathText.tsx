"use client";

import { MathJax } from "better-react-mathjax";
import { normalizeLatexSource } from "@/lib/latex";
import { MediaImageGroup, QuestionMediaLayout } from "@/components/common/QuestionMediaLayout";

type Segment = { kind: "text" | "math" | "bold"; value: string; display?: boolean };
type PipeTable = { headers: string[]; rows: string[][] };
type ContentBlock = { kind: "text"; value: string } | { kind: "table"; table: PipeTable };

function splitSegments(value: string): Segment[] {
    const text = normalizeLatexSource(value).replace(/<br\s*\/?\s*>/gi, "\n");
    const pattern = /(\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|\*\*[\s\S]+?\*\*)/g;
    const segments: Segment[] = [];
    let last = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
        if (match.index > last) segments.push({ kind: "text", value: text.slice(last, match.index) });
        const token = match[0];
        if (token.startsWith("**")) {
            segments.push({ kind: "bold", value: token.slice(2, -2) });
            last = match.index + token.length;
            continue;
        }
        const display = token.startsWith("$$") || token.startsWith("\\[");
        const value = display
            ? token.slice(2, -2)
            : token.startsWith("$")
                ? token.slice(1, -1)
                : token.slice(2, -2);
        segments.push({ kind: "math", value, display });
        last = match.index + token.length;
    }
    if (!segments.length && last === 0 && text.trimStart().startsWith("$")) {
        const start = text.indexOf("$");
        return [{ kind: "math", value: text.slice(start + 1).trim(), display: false }];
    }
    if (last < text.length) segments.push({ kind: "text", value: text.slice(last) });
    return segments.length ? segments : [{ kind: "text", value: "" }];
}

function renderInlineSegments(text: string) {
    return (
        <>
            {splitSegments(text).map((segment, index) =>
                segment.kind === "math" ? (
                    (() => {
                        const responsiveArray =
                            /\\begin\{array\}\s*\{[^}]*\|[^}]*\}/.test(segment.value) &&
                            segment.value.includes("&");
                        const display = segment.display || responsiveArray;
                        const delimiter = display ? "$$" : "$";
                        const ScrollWrapper = display ? "div" : "span";
                        return (
                            <ScrollWrapper
                                key={`math-segment-${index}`}
                                className={`math-scroll${display ? " math-scroll-display" : ""}`}
                            >
                                <MathJax
                                    className={responsiveArray ? "math-text-array-table" : undefined}
                                    inline={!display}
                                    dynamic
                                >
                                    {`${delimiter}${segment.value || "\\,\u00a0"}${delimiter}`}
                                </MathJax>
                            </ScrollWrapper>
                        );
                    })()
                ) : segment.kind === "bold" ? (
                    <strong key={`bold-segment-${index}`} className="font-bold">
                        {renderInlineSegments(segment.value)}
                    </strong>
                ) : (
                    <span
                        key={`text-segment-${index}`}
                        className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]"
                    >
                        {segment.value || "\u00a0"}
                    </span>
                ),
            )}
        </>
    );
}

function parsePipeRow(line: string): string[] | null {
    const raw = line.trim();
    if (!raw.includes("|")) return null;

    const content = raw.startsWith("|") ? raw.slice(1) : raw;
    const cells: string[] = [];
    let cell = "";
    for (let index = 0; index < content.length; index += 1) {
        const character = content[index];
        if (character === "\\" && content[index + 1] === "|") {
            cell += "|";
            index += 1;
        } else if (character === "|") {
            cells.push(cell.trim());
            cell = "";
        } else {
            cell += character;
        }
    }
    cells.push(cell.trim());
    if (raw.endsWith("|") && cells[cells.length - 1] === "") cells.pop();
    return cells.length > 1 ? cells : null;
}

function isPipeSeparatorRow(cells: string[]) {
    return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell.replace(/\s+/g, "")));
}

function parseContentBlocks(text: string): ContentBlock[] {
    const lines = normalizeLatexSource(text).replace(/<br\s*\/?\s*>/gi, "\n").split(/\r?\n/);
    const blocks: ContentBlock[] = [];
    const textBuffer: string[] = [];
    const flushText = () => {
        const value = textBuffer.join("\n").trim();
        if (value) blocks.push({ kind: "text", value });
        textBuffer.length = 0;
    };

    let index = 0;
    while (index < lines.length) {
        const headers = parsePipeRow(lines[index]);
        const separator = index + 1 < lines.length ? parsePipeRow(lines[index + 1]) : null;
        if (headers && separator && headers.length === separator.length && isPipeSeparatorRow(separator)) {
            flushText();
            index += 2;
            const rows: string[][] = [];
            while (index < lines.length) {
                const row = parsePipeRow(lines[index]);
                if (!row) break;
                rows.push(row);
                index += 1;
            }
            blocks.push({ kind: "table", table: { headers, rows } });
            continue;
        }
        textBuffer.push(lines[index]);
        index += 1;
    }

    flushText();
    return blocks;
}

export function MathText({ text, className = "" }: { text: string; className?: string }) {
    const blocks = parseContentBlocks(text);
    return (
        <div className={`math-text min-w-0 w-full max-w-full space-y-3 [overflow-wrap:anywhere] ${className}`}>
            {blocks.map((block, blockIndex) => block.kind === "text" ? (
                <div key={`text-block-${blockIndex}`} className="min-w-0 [overflow-wrap:anywhere]">
                    {renderInlineSegments(block.value)}
                </div>
            ) : (
                <div key={`table-block-${blockIndex}`} className="rich-stem-table-wrapper min-w-0 max-w-full rounded-lg border" style={{ borderColor: "var(--border)" }}>
                    <table className="rich-stem-table w-full border-collapse text-sm sm:text-base">
                        <thead>
                            <tr style={{ background: "var(--muted)" }}>
                                {block.table.headers.map((header, headerIndex) => (
                                    <th key={`header-${headerIndex}`} className="rich-stem-table-cell border px-3 py-2 text-left font-semibold" style={{ borderColor: "var(--border)" }}>
                                        {renderInlineSegments(header)}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {block.table.rows.map((row, rowIndex) => (
                                <tr key={`row-${rowIndex}`}>
                                    {block.table.headers.map((_, cellIndex) => (
                                        <td key={`cell-${cellIndex}`} className="rich-stem-table-cell align-top border px-3 py-2" style={{ borderColor: "var(--border)" }}>
                                            {renderInlineSegments(row[cellIndex] ?? "")}
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ))}
        </div>
    );
}

export function QuestionContent({
    text,
    imageUrls = [],
    imageSvg,
    className = "",
}: {
    text: string;
    imageUrls?: string[];
    imageSvg?: string | null;
    className?: string;
}) {
    const urls = imageUrls.map((url) => url.trim()).filter(Boolean);
    return (
        <QuestionMediaLayout
            imageUrls={urls}
            imageSvg={imageSvg}
            altBase="Question image"
            hasText={Boolean(text.trim())}
            className={`exam-question-media-layout min-w-0 max-w-full [overflow-wrap:anywhere] leading-relaxed ${className}`.trim()}
        >
            <MathText text={text} />
        </QuestionMediaLayout>
    );
}

export function OptionContent({ text, imageUrls = [], imageSvg, className = "" }: { text: string; imageUrls?: string[]; imageSvg?: string | null; className?: string }) {
    const urls = imageUrls.map((url) => url.trim()).filter(Boolean);
    return (
        <div className={`min-w-0 max-w-full [overflow-wrap:anywhere] ${className}`}>
            <MathText text={text} />
            {imageSvg ? (
                <MediaImageGroup
                    imageUrls={[]}
                    imageSvgs={[imageSvg]}
                    altBase="Option image"
                    variant="option"
                    maxImageHeight={320}
                    className="mt-2"
                />
            ) : null}
            {urls.length ? (
                <MediaImageGroup
                    imageUrls={urls}
                    altBase="Option image"
                    variant="option"
                    maxImageHeight={320}
                    className="mt-2"
                />
            ) : null}
        </div>
    );
}
