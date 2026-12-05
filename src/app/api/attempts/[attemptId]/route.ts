import { prisma } from "@/server/db";
import { getAuthUserId } from "@/server/auth";
import { json } from "@/server/json";
import { autoSubmitAttemptIfOverdue } from "@/server/attempt-finalize";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ParamsSchema = z.object({ attemptId: z.string().uuid() });

function normalizeDisplayText(value: string) {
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

    // Minimal unescape for leftover quote artifacts.
    s = s.replace(/\\"/g, '"');
    s = s.replace(/\\'/g, "'");

    // If LaTeX delimiters are unbalanced, escape $ to avoid MathJax "Math input error".
    const dollarCount = (s.match(/\$/g) ?? []).length;
    if (dollarCount % 2 === 1) {
        s = s.replace(/\$/g, "\\$");
    }

    return s.trim();
}

function normalizeMaybeText(value: unknown): string {
    return typeof value === "string" ? normalizeDisplayText(value) : "";
}

function coerceQuestionOptions(value: unknown): Array<{ key: string; text: string; imageUrl: string | null; imageSvg: string | null }> {
    let parsed = value;

    if (typeof parsed === "string") {
        try {
            parsed = JSON.parse(parsed);
        } catch {
            return [];
        }
    }

    if (Array.isArray(parsed)) {
        const out: Array<{ key: string; text: string; imageUrl: string | null; imageSvg: string | null }> = [];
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
                return { key, text: normalizeDisplayText(raw), imageUrl: null as string | null, imageSvg: null as string | null };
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

            return { key, text: "", imageUrl: null as string | null, imageSvg: null as string | null };
        });
    }

    return [];
}

export async function GET(
    _req: Request,
    ctx: { params: Promise<{ attemptId: string }> },
) {
    const userId = await getAuthUserId();
    if (!userId) {
        return json({ error: "Unauthorized" }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { name: true },
    });

    const params = ParamsSchema.safeParse(await ctx.params);
    if (!params.success) {
        return json({ error: "Invalid attempt id" }, { status: 400 });
    }

    const attempt = await prisma.studentAttempt.findFirst({
        where: { id: params.data.attemptId, studentId: userId },
        select: {
            id: true,
            status: true,
            startTimestamp: true,
            test: {
                select: { id: true, title: true, totalDurationMinutes: true, isAdvancedFormat: true, reviewed: true },
            },
            questionOrder: true,
            optionOrders: true,
            responses: {
                select: {
                    questionId: true,
                    selectedAnswer: true,
                    paletteStatus: true,
                    timeSpentSeconds: true,
                    lastUpdated: true,
                },
            },
        },
    });

    if (!attempt || !attempt.test.reviewed) {
        return json({ error: "Attempt not found" }, { status: 404 });
    }

    let effectiveStatus = attempt.status;
    const auto = await autoSubmitAttemptIfOverdue(prisma, {
        id: attempt.id,
        status: attempt.status,
        startTimestamp: attempt.startTimestamp,
        test: { totalDurationMinutes: attempt.test.totalDurationMinutes },
        responses: attempt.responses.map((r) => ({
            questionId: r.questionId,
            selectedAnswer: r.selectedAnswer,
        })),
    });
    if (auto.didAutoSubmit) {
        effectiveStatus = "AUTO_SUBMITTED";
    }

    const storedQuestionOrder = attempt.questionOrder as string[];
    // Prefer the test's defined order so questions are sequential by section,
    // even if older attempts stored a randomized order.
    let questionOrder = storedQuestionOrder;
    const testOrder = await prisma.testQuestion.findMany({
        where: { testId: attempt.test.id },
        orderBy: { orderIndex: "asc" },
        select: { questionId: true },
    });
    const testQuestionOrder = testOrder.map((x) => x.questionId);
    if (testQuestionOrder.length) {
        const storedSet = new Set(storedQuestionOrder);
        const allPresent = testQuestionOrder.every((qid) => storedSet.has(qid));
        if (allPresent) questionOrder = testQuestionOrder;
    }

    const questions = await prisma.question.findMany({
        where: { id: { in: questionOrder } },
        select: {
            id: true,
            subject: { select: { id: true, name: true } },
            topicName: true,
            questionText: true,
            imageUrls: true,
            imageSvg: true,
            options: true,
            markingSchemeType: true,
        },
    });
    const byId = new Map(questions.map((q) => [q.id, q] as const));

    const orderedQuestions = questionOrder
        .map((qid) => {
            const q = byId.get(qid);
            if (!q) return null;

            const parsedOptions = coerceQuestionOptions(q.options);
            const parsedByKey = new Map(parsedOptions.map((o) => [o.key, o] as const));
            const fallbackOrder = parsedOptions.map((o) => o.key);
            // Always serve canonical option order (no shuffle), including old attempts.
            const order = fallbackOrder;
            const orderedOptions = order
                .map((k) => parsedByKey.get(k))
                .filter((o): o is { key: string; text: string; imageUrl: string | null; imageSvg: string | null } => Boolean(o));

            return {
                id: q.id,
                subject: q.subject,
                topicName: normalizeMaybeText(q.topicName),
                questionText: normalizeMaybeText(q.questionText),
                imageUrls: Array.isArray(q.imageUrls)
                    ? (q.imageUrls as unknown[]).map(String)
                    : null,
                imageSvg: q.imageSvg,
                options: orderedOptions,
                markingSchemeType: q.markingSchemeType,
            };
        })
        .filter(Boolean);

    return json({
        attempt: {
            id: attempt.id,
            status: effectiveStatus,
            startTimestamp: attempt.startTimestamp,
            test: attempt.test,
            questions: orderedQuestions,
            responses: attempt.responses,
            serverNow: new Date().toISOString(),
            studentName: user?.name ?? null,
        },
    });
}
