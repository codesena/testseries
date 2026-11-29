"use client";

import { MathJax } from "better-react-mathjax";
import { normalizeLatexSource } from "@/lib/latex";
import { MediaImageGroup, QuestionMediaLayout } from "@/components/common/QuestionMediaLayout";

type Segment = { kind: "text" | "math"; value: string; display?: boolean };

function splitSegments(value: string): Segment[] {
    const text = normalizeLatexSource(value).replace(/<br\s*\/?\s*>/gi, "\n");
    const pattern = /(\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\])/g;
    const segments: Segment[] = [];
    let last = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
        if (match.index > last) segments.push({ kind: "text", value: text.slice(last, match.index) });
        const token = match[0];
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

export function MathText({ text, className = "" }: { text: string; className?: string }) {
    const normalizedText = normalizeLatexSource(text).replace(/<br\s*\/?\s*>/gi, "\n");
    return (
        <div className={`math-text min-w-0 w-full max-w-full [overflow-wrap:anywhere] ${className}`}>
            {splitSegments(normalizedText).map((segment, index) =>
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
                ) : (
                    <span
                        key={`text-segment-${index}`}
                        className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]"
                    >
                        {segment.value || "\u00a0"}
                    </span>
                ),
            )}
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
