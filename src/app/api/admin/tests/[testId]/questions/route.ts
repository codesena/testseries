import { MarkingSchemeType, Prisma } from "@prisma/client";
import { getAuthUser } from "@/server/auth";
import { isAdminUsername } from "@/server/admin";
import { prisma } from "@/server/db";
import { json } from "@/server/json";
import { areOptionSvgSourcesSafe, isSafeSvgSource } from "@/lib/svg";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Params = z.object({ testId: z.string().uuid() });
const QuestionBody = z.object({
    subjectId: z.number().int(),
    topicName: z.string().trim().min(1).max(400),
    questionText: z.string().trim().min(1),
    imageUrls: z.unknown().nullable().optional(),
    imageSvg: z.string().max(250_000).nullable().optional().refine((value) => value == null || isSafeSvgSource(value), "SVG must be self-contained markup without scripts or external references"),
    options: z.unknown().refine(areOptionSvgSourcesSafe, "Option SVGs must be self-contained markup without scripts or external references"),
    correctAnswer: z.unknown(),
    markingSchemeType: z.nativeEnum(MarkingSchemeType),
    difficultyRank: z.number().int().nullable().optional(),
});

async function ensureAdmin() {
    const auth = await getAuthUser();
    if (!auth) return { ok: false as const, res: json({ error: "Unauthorized" }, { status: 401 }) };
    if (!isAdminUsername(auth.username)) return { ok: false as const, res: json({ error: "Forbidden" }, { status: 403 }) };
    return { ok: true as const };
}

export async function POST(req: Request, ctx: { params: Promise<{ testId: string }> }) {
    const access = await ensureAdmin();
    if (!access.ok) return access.res;
    const params = Params.safeParse(await ctx.params);
    if (!params.success) return json({ error: "Invalid test id" }, { status: 400 });
    const body = QuestionBody.safeParse(await req.json().catch(() => null));
    if (!body.success) return json({ error: "Invalid question JSON", details: body.error.flatten() }, { status: 400 });
    if (body.data.options == null || body.data.correctAnswer == null) return json({ error: "options and correctAnswer are required" }, { status: 400 });

    const [test, subject] = await Promise.all([
        prisma.testSeries.findUnique({ where: { id: params.data.testId }, select: { id: true } }),
        prisma.subjectCategory.findUnique({ where: { id: body.data.subjectId }, select: { id: true } }),
    ]);
    if (!test) return json({ error: "Paper not found" }, { status: 404 });
    if (!subject) return json({ error: "Choose a valid subject" }, { status: 400 });

    const imageUrls: Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput = body.data.imageUrls == null
        ? Prisma.JsonNull
        : body.data.imageUrls as Prisma.InputJsonValue;
    const created = await prisma.$transaction(async (tx) => {
        const last = await tx.testQuestion.findFirst({ where: { testId: test.id }, orderBy: { orderIndex: "desc" }, select: { orderIndex: true } });
        const question = await tx.question.create({
            data: {
                subjectId: subject.id,
                topicName: body.data.topicName,
                questionText: body.data.questionText,
                imageUrls,
                imageSvg: body.data.imageSvg ?? null,
                options: body.data.options as Prisma.InputJsonValue,
                correctAnswer: body.data.correctAnswer as Prisma.InputJsonValue,
                markingSchemeType: body.data.markingSchemeType,
                difficultyRank: body.data.difficultyRank ?? null,
            },
            select: { id: true },
        });
        await tx.testQuestion.create({ data: { testId: test.id, questionId: question.id, orderIndex: (last?.orderIndex ?? -1) + 1 } });
        return question;
    });

    return json({ ok: true, questionId: created.id });
}
