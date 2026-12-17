import { MarkingSchemeType, Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { getAuthUser } from "@/server/auth";
import { isAdminUsername } from "@/server/admin";
import { prisma } from "@/server/db";
import { json } from "@/server/json";
import { areOptionSvgSourcesSafe, isSafeSvgSource } from "@/lib/svg";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Params = z.object({ testId: z.string().uuid() });
const Question = z.object({
    id: z.string().uuid().optional(),
    subjectId: z.number().int(),
    subjectName: z.string().optional(),
    topicName: z.string().trim().min(1),
    questionText: z.string().trim().min(1),
    imageUrls: z.unknown().nullable().optional(),
    imageSvg: z.string().max(250_000).nullable().optional().refine((value) => value == null || isSafeSvgSource(value), "SVG must be valid, self-contained markup without scripts or external references"),
    options: z.unknown().refine(areOptionSvgSourcesSafe, "Option SVGs must be self-contained markup without scripts or external references"),
    correctAnswer: z.unknown(),
    markingSchemeType: z.nativeEnum(MarkingSchemeType),
    difficultyRank: z.number().int().nullable().optional(),
    orderIndex: z.number().int().nonnegative().optional(),
});
const Paper = z.object({
    title: z.string().trim().min(1).max(256),
    totalDurationMinutes: z.number().int().positive(),
    isAdvancedFormat: z.boolean().optional(),
    questions: z.array(Question),
});
const PaperPatch = z.object({
    title: z.string().trim().min(1).max(256).optional(),
    reviewed: z.boolean().optional(),
    source: z.string().trim().max(1000).nullable().optional(),
}).refine((body) => body.title !== undefined || body.reviewed !== undefined || body.source !== undefined, {
    message: "At least one paper field is required",
});

async function gate() {
    const auth = await getAuthUser();
    if (!auth) return { ok: false as const, res: json({ error: "Unauthorized" }, { status: 401 }) };
    if (!isAdminUsername(auth.username)) return { ok: false as const, res: json({ error: "Forbidden" }, { status: 403 }) };
    return { ok: true as const };
}

export async function GET(_req: Request, ctx: { params: Promise<{ testId: string }> }) {
    const access = await gate();
    if (!access.ok) return access.res;
    const params = Params.safeParse(await ctx.params);
    if (!params.success) return json({ error: "Invalid test id" }, { status: 400 });
    const test = await prisma.testSeries.findUnique({
        where: { id: params.data.testId },
        select: {
            id: true, title: true, totalDurationMinutes: true, isAdvancedFormat: true,
            questions: { orderBy: { orderIndex: "asc" }, select: {
                orderIndex: true,
                question: { select: { id: true, subjectId: true, topicName: true, questionText: true, imageUrls: true, imageSvg: true, options: true, correctAnswer: true, markingSchemeType: true, difficultyRank: true, subject: { select: { name: true } } } },
            } },
        },
    });
    if (!test) return json({ error: "Test not found" }, { status: 404 });
    return json({ paper: { id: test.id, title: test.title, totalDurationMinutes: test.totalDurationMinutes, isAdvancedFormat: test.isAdvancedFormat, questions: test.questions.map((link) => ({ ...link.question, subjectName: link.question.subject.name, orderIndex: link.orderIndex })) } });
}

export async function PATCH(req: Request, ctx: { params: Promise<{ testId: string }> }) {
    const access = await gate();
    if (!access.ok) return access.res;

    const params = Params.safeParse(await ctx.params);
    if (!params.success) return json({ error: "Invalid test id" }, { status: 400 });

    const body = PaperPatch.safeParse(await req.json().catch(() => null));
    if (!body.success) return json({ error: "Invalid paper details", details: body.error.flatten() }, { status: 400 });

    const existing = await prisma.testSeries.findUnique({
        where: { id: params.data.testId },
        select: { id: true },
    });
    if (!existing) return json({ error: "Test not found" }, { status: 404 });

    const paper = await prisma.testSeries.update({
        where: { id: params.data.testId },
        data: { title: body.data.title, reviewed: body.data.reviewed, source: body.data.source },
        select: { id: true, title: true, reviewed: true, source: true },
    });

    return json({ ok: true, paper });
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ testId: string }> }) {
    const access = await gate();
    if (!access.ok) return access.res;

    const params = Params.safeParse(await ctx.params);
    if (!params.success) return json({ error: "Invalid test id" }, { status: 400 });

    const test = await prisma.testSeries.findUnique({
        where: { id: params.data.testId },
        select: { id: true, title: true, _count: { select: { attempts: true } } },
    });
    if (!test) return json({ error: "Paper not found" }, { status: 404 });
    if (test._count.attempts > 0) {
        return json({ error: `Cannot delete this paper because it has ${test._count.attempts} attempt(s).` }, { status: 409 });
    }

    await prisma.testSeries.delete({ where: { id: test.id }, select: { id: true } });
    return json({ ok: true, deletedTestId: test.id, title: test.title });
}

export async function PUT(req: Request, ctx: { params: Promise<{ testId: string }> }) {
    const access = await gate();
    if (!access.ok) return access.res;
    const params = Params.safeParse(await ctx.params);
    if (!params.success) return json({ error: "Invalid test id" }, { status: 400 });
    const body = Paper.safeParse(await req.json().catch(() => null));
    if (!body.success) return json({ error: "Invalid paper JSON", details: body.error.flatten() }, { status: 400 });
    try {
        const result = await prisma.$transaction(async (tx) => {
            const existing = await tx.testSeries.findUnique({ where: { id: params.data.testId }, select: { id: true } });
            if (!existing) throw new Error("Test not found");
            const newQuestions: Prisma.QuestionCreateManyInput[] = [];
            const questionLinks: Prisma.TestQuestionCreateManyInput[] = [];
            for (const [index, item] of body.data.questions.entries()) {
                const baseData = {
                    subjectId: item.subjectId,
                    topicName: item.topicName,
                    questionText: item.questionText,
                    imageSvg: item.imageSvg ?? null,
                    options: item.options as Prisma.InputJsonValue,
                    correctAnswer: item.correctAnswer as Prisma.InputJsonValue,
                    markingSchemeType: item.markingSchemeType,
                    difficultyRank: item.difficultyRank ?? null,
                };
                const questionId = item.id ?? randomUUID();
                if (item.id) {
                    const imageUrlsPatch = item.imageUrls === undefined
                        ? {}
                        : {
                            imageUrls: item.imageUrls === null
                                ? Prisma.JsonNull
                                : (item.imageUrls as Prisma.InputJsonValue),
                        };
                    await tx.question.update({ where: { id: item.id }, data: { ...baseData, ...imageUrlsPatch } });
                } else {
                    const imageUrls: Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput =
                        item.imageUrls == null ? Prisma.JsonNull : (item.imageUrls as Prisma.InputJsonValue);
                    newQuestions.push({ id: questionId, ...baseData, imageUrls });
                }
                questionLinks.push({ testId: params.data.testId, questionId, orderIndex: item.orderIndex ?? index });
            }
            if (newQuestions.length) await tx.question.createMany({ data: newQuestions });
            await tx.testQuestion.deleteMany({ where: { testId: params.data.testId } });
            if (questionLinks.length) await tx.testQuestion.createMany({ data: questionLinks });
            await tx.testSeries.update({ where: { id: params.data.testId }, data: { title: body.data.title, totalDurationMinutes: body.data.totalDurationMinutes, isAdvancedFormat: body.data.isAdvancedFormat } });
            return { questionCount: body.data.questions.length };
        }, { maxWait: 10_000, timeout: 30_000 });
        return json({ ok: true, ...result });
    } catch (error) {
        return json({ error: error instanceof Error ? error.message : "Failed to save paper" }, { status: 400 });
    }
}
