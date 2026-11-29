import { ExamV2QuestionType, Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/server/db";
import { json } from "@/server/json";
import { ensureAdminGate } from "@/server/exam-v2/admin";
import { isSafeSvgSource } from "@/lib/svg";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Params = z.object({ examId: z.string().uuid() });
const Body = z.object({
    subject: z.enum(["PHYSICS", "CHEMISTRY", "MATHEMATICS"]),
    sectionCode: z.string().trim().min(1).max(32),
    question: z.object({
        questionType: z.nativeEnum(ExamV2QuestionType),
        stemRich: z.string().trim().min(1),
        stemAssets: z.unknown().nullable().optional(),
        imageUrls: z.array(z.string().trim().min(1)).optional(),
        imageSvg: z.string().max(250_000).nullable().optional().refine((value) => value == null || isSafeSvgSource(value), "Question SVG must be self-contained markup without scripts or external references"),
        payload: z.unknown().nullable().optional(),
        difficultyRank: z.number().int().nullable().optional(),
        markingSchemeName: z.string().trim().min(1).optional(),
        options: z.array(z.object({
            optionKey: z.string().trim().min(1).max(16),
            labelRich: z.string().trim().min(1),
            assets: z.unknown().nullable().optional(),
            imageUrls: z.array(z.string().trim().min(1)).optional(),
            imageSvg: z.string().max(250_000).nullable().optional().refine((value) => value == null || isSafeSvgSource(value), "Option SVG must be self-contained markup without scripts or external references"),
            isCorrect: z.boolean().nullable().optional(),
        })).optional(),
        matchItems: z.array(z.object({
            listName: z.string().trim().min(1).max(64),
            itemKey: z.string().trim().min(1).max(32),
            labelRich: z.string().trim().min(1),
        })).optional(),
    }),
});

function nullableJson(value: unknown): Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput {
    return value == null ? Prisma.JsonNull : value as Prisma.InputJsonValue;
}

function withImages(assets: unknown, imageUrls?: string[], imageSvg?: string | null) {
    const hasImageFields = Boolean(imageUrls?.length || imageSvg);
    if (!hasImageFields) return nullableJson(assets);

    const normalized: Record<string, unknown> = assets && typeof assets === "object" && !Array.isArray(assets)
        ? { ...(assets as Record<string, unknown>) }
        : Array.isArray(assets)
            ? { imageUrls: assets }
            : typeof assets === "string" && assets.trim()
                ? { imageUrls: assets.split(/[\r\n,;]+/).map((url) => url.trim()).filter(Boolean) }
                : {};
    if (imageUrls?.length) normalized.imageUrls = imageUrls;
    if (imageSvg) normalized.imageSvg = imageSvg;
    return nullableJson(normalized);
}

export async function POST(req: Request, ctx: { params: Promise<{ examId: string }> }) {
    const gate = await ensureAdminGate();
    if (!gate.ok) return gate.res;
    const params = Params.safeParse(await ctx.params);
    if (!params.success) return json({ error: "Invalid exam id" }, { status: 400 });
    const body = Body.safeParse(await req.json().catch(() => null));
    if (!body.success) return json({ error: "Invalid question JSON", details: body.error.flatten() }, { status: 400 });

    const destination = await prisma.examV2Section.findFirst({
        where: {
            sectionCode: body.data.sectionCode,
            examSubject: { examId: params.data.examId, subject: body.data.subject },
        },
        select: { id: true },
    });
    if (!destination) return json({ error: "The selected section does not exist in this paper" }, { status: 404 });

    let markingSchemeId: string | null = null;
    const schemeName = body.data.question.markingSchemeName;
    if (schemeName) {
        const scheme = await prisma.examV2MarkingScheme.findUnique({ where: { name: schemeName }, select: { id: true, questionType: true } });
        if (!scheme) return json({ error: `Unknown marking scheme: ${schemeName}` }, { status: 400 });
        if (scheme.questionType !== body.data.question.questionType) return json({ error: "Marking scheme type does not match question type" }, { status: 400 });
        markingSchemeId = scheme.id;
    }

    const question = body.data.question;
    const payloadObject = question.payload && typeof question.payload === "object" && !Array.isArray(question.payload)
        ? question.payload as Record<string, unknown>
        : {};
    const correctAnswer = payloadObject.correctAnswer;
    const newQuestion = await prisma.$transaction(async (tx) => {
        const lastBlock = await tx.examV2Block.findFirst({ where: { sectionId: destination.id }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
        const block = await tx.examV2Block.create({
            data: { sectionId: destination.id, blockType: "QUESTION", sortOrder: (lastBlock?.sortOrder ?? -1) + 1 },
            select: { id: true },
        });
        const created = await tx.examV2Question.create({
            data: {
                blockId: block.id,
                questionType: question.questionType,
                stemRich: question.stemRich,
                stemAssets: withImages(question.stemAssets, question.imageUrls, question.imageSvg),
                payload: nullableJson(question.payload),
                difficultyRank: question.difficultyRank ?? null,
                marksSchemeId: markingSchemeId,
            },
            select: { id: true },
        });
        if (question.options?.length) {
            await tx.examV2QuestionOption.createMany({
                data: question.options.map((option, sortOrder) => {
                    let derivedCorrect: boolean | null = option.isCorrect ?? null;
                    if (option.isCorrect == null && question.questionType === "MULTI_CORRECT") {
                        derivedCorrect = Array.isArray(correctAnswer) && correctAnswer.map(String).includes(option.optionKey);
                    } else if (option.isCorrect == null && (question.questionType === "SINGLE_CORRECT" || question.questionType === "MATCHING_LIST")) {
                        derivedCorrect = String(correctAnswer ?? "") === option.optionKey;
                    }
                    return {
                        questionId: created.id,
                        optionKey: option.optionKey,
                        labelRich: option.labelRich,
                        assets: withImages(option.assets, option.imageUrls, option.imageSvg),
                        sortOrder,
                        isCorrect: derivedCorrect,
                    };
                }),
            });
        }
        if (question.matchItems?.length) {
            await tx.examV2QuestionMatchItem.createMany({
                data: question.matchItems.map((item, sortOrder) => ({ questionId: created.id, ...item, sortOrder })),
            });
        }
        return created;
    });

    return json({ ok: true, questionId: newQuestion.id });
}
