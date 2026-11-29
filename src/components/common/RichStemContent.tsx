"use client";

import { MathText } from "@/components/common/MathText";
import { MediaImageGroup, QuestionMediaLayout } from "@/components/common/QuestionMediaLayout";

type ParsedPipeTable = {
    headers: string[];
    rows: string[][];
};

type StemBlock =
    | { kind: "text"; text: string }
    | { kind: "table"; table: ParsedPipeTable };

type CellSegment =
    | { kind: "text"; text: string }
    | { kind: "image"; alt: string; url: string };

function sanitizeRenderableText(input: string): string {
    return input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
}

function parsePipeRow(line: string): string[] | null {
    if (!line.includes("|")) return null;
    const raw = line.trim();
    if (!raw) return null;

    const trimmed = raw.replace(/^\|/, "").replace(/\|$/, "");
    const cells = trimmed.split("|").map((c) => c.trim());
    return cells.length ? cells : null;
}

function isPipeSeparatorRow(cells: string[]): boolean {
    return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell.replace(/\s+/g, "")));
}

function parseStemBlocksWithPipeTables(stem: string): StemBlock[] {
    const lines = stem.split(/\r?\n/);
    const blocks: StemBlock[] = [];
    const textBuffer: string[] = [];

    const flushText = () => {
        const text = textBuffer.join("\n").trim();
        if (text) blocks.push({ kind: "text", text });
        textBuffer.length = 0;
    };

    let i = 0;
    while (i < lines.length) {
        const head = parsePipeRow(lines[i]);
        const sep = i + 1 < lines.length ? parsePipeRow(lines[i + 1]) : null;

        if (head && sep && head.length === sep.length && isPipeSeparatorRow(sep)) {
            flushText();
            i += 2;
            const rows: string[][] = [];
            while (i < lines.length) {
                const row = parsePipeRow(lines[i]);
                if (!row) break;
                rows.push(row);
                i += 1;
            }
            blocks.push({ kind: "table", table: { headers: head, rows } });
            continue;
        }

        textBuffer.push(lines[i]);
        i += 1;
    }

    flushText();
    return blocks;
}

function parseCellSegments(cell: string): CellSegment[] {
    const out: CellSegment[] = [];
    const markdownImagePattern = /!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g;
    const urlPattern = /(https?:\/\/[^\s)]+)/g;

    const pushTextWithUrlImages = (text: string) => {
        let urlLast = 0;
        let urlMatch: RegExpExecArray | null = null;
        while ((urlMatch = urlPattern.exec(text)) !== null) {
            const url = urlMatch[1];
            const start = urlMatch.index;
            if (start > urlLast) {
                out.push({ kind: "text", text: text.slice(urlLast, start) });
            }
            out.push({ kind: "image", alt: "Cell image", url });
            urlLast = start + url.length;
        }

        if (urlLast < text.length) {
            out.push({ kind: "text", text: text.slice(urlLast) });
        }
    };

    let last = 0;
    let match: RegExpExecArray | null = null;
    while ((match = markdownImagePattern.exec(cell)) !== null) {
        const [full, alt, url] = match;
        const start = match.index;
        if (start > last) {
            pushTextWithUrlImages(cell.slice(last, start));
        }
        out.push({ kind: "image", alt: alt || "Cell image", url });
        last = start + full.length;
    }

    if (last < cell.length) {
        pushTextWithUrlImages(cell.slice(last));
    }

    return out.length ? out : [{ kind: "text", text: cell }];
}

export function RichStemContent({ text }: { text: string }) {
    const blocks = parseStemBlocksWithPipeTables(text);

    return (
        <div className="min-w-0 max-w-full space-y-3 [overflow-wrap:anywhere]">
            {blocks.map((block, idx) => (
                block.kind === "text" ? (
                    (() => {
                        const segments = parseCellSegments(block.text);
                        const imageUrls = segments.flatMap((segment) => segment.kind === "image" ? [segment.url] : []);
                        const textSegments = segments.flatMap((segment) => segment.kind === "text" ? [segment] : []);
                        return (
                            <QuestionMediaLayout
                                key={`stem-text-${idx}`}
                                imageUrls={imageUrls}
                                altBase="Question image"
                                hasText={textSegments.some((segment) => segment.text.trim().length > 0)}
                                maxImageHeight={280}
                                className="exam-question-media-layout"
                            >
                                <div className="min-w-0 max-w-full space-y-2 [overflow-wrap:anywhere]">
                                    {textSegments.map((segment, sIdx) => (
                                        <div key={`stem-text-seg-${idx}-${sIdx}`} className="space-y-1">
                                            <MathText text={sanitizeRenderableText(segment.text)} />
                                        </div>
                                    ))}
                                </div>
                            </QuestionMediaLayout>
                        );
                    })()
                ) : (
                    <div key={`stem-table-${idx}`} className="rich-stem-table-wrapper min-w-0 max-w-full rounded-lg border" style={{ borderColor: "var(--border)" }}>
                        <table className="rich-stem-table w-full table-fixed border-collapse text-sm sm:text-base">
                            <thead>
                                <tr style={{ background: "var(--muted)" }}>
                                    {block.table.headers.map((h, hIdx) => (
                                        <th key={`h-${hIdx}`} className="rich-stem-table-cell border px-3 py-2 text-left font-semibold" style={{ borderColor: "var(--border)" }}>
                                            <MathText text={sanitizeRenderableText(h)} />
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {block.table.rows.map((row, rIdx) => (
                                    <tr key={`r-${rIdx}`}>
                                        {row.map((cell, cIdx) => {
                                            const segments = parseCellSegments(cell);
                                            return (
                                                <td key={`c-${rIdx}-${cIdx}`} className="rich-stem-table-cell align-top border px-3 py-2" style={{ borderColor: "var(--border)" }}>
                                                    <div className="space-y-2">
                                                        {segments.map((segment, sIdx) => (
                                                            segment.kind === "text" ? (
                                                                <MathText key={`t-${sIdx}`} text={sanitizeRenderableText(segment.text)} />
                                                            ) : (
                                                                <div key={`i-${sIdx}`}>
                                                                    <MediaImageGroup
                                                                        imageUrls={[segment.url]}
                                                                        altBase={segment.alt}
                                                                        variant="question"
                                                                        maxImageHeight={192}
                                                                    />
                                                                </div>
                                                            )
                                                        ))}
                                                    </div>
                                                </td>
                                            );
                                        })}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )
            ))}
        </div>
    );
}
