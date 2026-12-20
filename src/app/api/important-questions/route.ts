import { prisma } from "@/server/db";
import { getAuthUserId } from "@/server/auth";
import { evaluateResponse } from "@/server/evaluate";
import { json } from "@/server/json";
import { coerceQuestionOptions, normalizeMaybeText } from "@/lib/question-display";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UpsertSchema = z.object({
    questionId: z.string().uuid(),
    attemptId: z.string().uuid().optional().nullable(),
    note: z.string().max(4000).optional().nullable(),
});

const DeleteQuerySchema = z.object({
    questionId: z.string().uuid(),
});

function normalizeNote(value: string | null | undefined): string | null {
    if (value == null) return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
}

function isAttemptedAnswer(selectedAnswer: unknown): boolean {
    if (selectedAnswer == null) return false;
    if (typeof selectedAnswer === "string") return selectedAnswer.trim() !== "";
    if (Array.isArray(selectedAnswer)) return selectedAnswer.length > 0;
    return true;
}

export async function GET() {
    const userId = await getAuthUserId();
    if (!userId) {
        return json({ error: "Unauthorized" }, { status: 401 });
    }

    const marks = await prisma.importantQuestion.findMany({
        where: { userId },
        orderBy: { updatedAt: "desc" },
        select: {
            questionId: true,
            attemptId: true,
            testId: true,
            note: true,
            createdAt: true,
            updatedAt: true,
            attempt: {
                select: {
                    id: true,
                    testId: true,
                    startTimestamp: true,
                    endTimestamp: true,
                    test: { select: { id: true, title: true } },
                },
            },
            question: {
                select: {
                    id: true,
                    subjectId: true,
                    topicName: true,
                    questionText: true,
                    imageUrls: true,
                    imageSvg: true,
                    options: true,
                    correctAnswer: true,
                    markingSchemeType: true,
                    subject: { select: { id: true, name: true } },
                    tests: {
                        select: {
                            testId: true,
                            orderIndex: true,
                            test: { select: { id: true, title: true } },
                        },
                        orderBy: { orderIndex: "asc" },
                    },
                },
            },
        },
    });

    if (marks.length === 0) {
        return json({ items: [] });
    }

    const extraTestIds = Array.from(
        new Set(
            marks
                .map((m) => m.testId)
                .filter((id): id is string => Boolean(id)),
        ),
    );
    const attemptIds = Array.from(
        new Set(
            marks
                .map((m) => m.attemptId)
                .filter((id): id is string => Boolean(id)),
        ),
    );
    const questionIds = marks.map((m) => m.questionId);

    const [tests, responses] = await Promise.all([
        extraTestIds.length > 0
            ? prisma.testSeries.findMany({
                where: { id: { in: extraTestIds } },
                select: { id: true, title: true },
            })
            : Promise.resolve([]),
        attemptIds.length > 0
            ? prisma.questionResponse.findMany({
                where: {
                    attemptId: { in: attemptIds },
                    questionId: { in: questionIds },
                },
                select: {
                    attemptId: true,
                    questionId: true,
                    selectedAnswer: true,
                    timeSpentSeconds: true,
                },
            })
            : Promise.resolve([]),
    ]);

    const testTitleById = new Map(tests.map((t) => [t.id, t.title] as const));
    const responseByKey = new Map(
        responses.map((r) => [`${r.attemptId}::${r.questionId}`, r] as const),
    );

    const items = marks.map((m) => {
        const q = m.question;
        const resolvedTestId = m.attempt?.testId ?? m.testId ?? q.tests[0]?.testId ?? null;
        const matchingTestLink = resolvedTestId
            ? q.tests.find((t) => t.testId === resolvedTestId) ?? q.tests[0] ?? null
            : q.tests[0] ?? null;

        const paperTitle =
            m.attempt?.test.title ??
            (resolvedTestId ? testTitleById.get(resolvedTestId) : undefined) ??
            matchingTestLink?.test.title ??
            "Unknown Paper";

        const questionNumber = matchingTestLink ? matchingTestLink.orderIndex + 1 : null;

        const resp = m.attemptId ? responseByKey.get(`${m.attemptId}::${m.questionId}`) : undefined;
        const selectedAnswer = resp?.selectedAnswer ?? null;
        const timeSpentSeconds = resp?.timeSpentSeconds ?? null;
        const attempted = resp ? isAttemptedAnswer(selectedAnswer) : null;
        const marksAwarded = resp
            ? evaluateResponse({
                userAnswer: selectedAnswer,
                correctAnswer: q.correctAnswer,
                schemeType: q.markingSchemeType,
            })
            : null;
        const correct = resp ? Boolean(attempted && (marksAwarded ?? 0) > 0) : null;

        return {
            questionId: m.questionId,
            attemptId: m.attemptId,
            testId: resolvedTestId,
            paperTitle,
            questionNumber,
            note: m.note,
            createdAt: m.createdAt.toISOString(),
            updatedAt: m.updatedAt.toISOString(),
            subjectId: q.subject.id,
            subject: q.subject.name,
            topicName: normalizeMaybeText(q.topicName) || "General",
            questionText: normalizeMaybeText(q.questionText),
            imageUrls: Array.isArray(q.imageUrls) ? (q.imageUrls as unknown[]).map(String) : null,
            imageSvg: q.imageSvg,
            options: coerceQuestionOptions(q.options),
            markingSchemeType: q.markingSchemeType,
            correctAnswer: q.correctAnswer,
            selectedAnswer,
            attempted,
            correct,
            marks: marksAwarded,
            timeSpentSeconds,
        };
    });

    return json({ items });
}

export async function POST(req: Request) {
    const userId = await getAuthUserId();
    if (!userId) {
        return json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = UpsertSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) {
        return json(
            { error: "Invalid request", details: body.error.flatten() },
            { status: 400 },
        );
    }

    const { questionId, attemptId } = body.data;
    const noteProvided = body.data.note !== undefined;
    const normalizedNote = normalizeNote(body.data.note);

    let resolvedAttemptId: string | null | undefined = undefined;
    let resolvedTestId: string | null | undefined = undefined;

    if (attemptId) {
        const attempt = await prisma.studentAttempt.findFirst({
            where: { id: attemptId, studentId: userId },
            select: { id: true, testId: true },
        });
        if (!attempt) {
            return json({ error: "Attempt not found" }, { status: 404 });
        }

        const questionOnTest = await prisma.testQuestion.findFirst({
            where: { testId: attempt.testId, questionId },
            select: { questionId: true },
        });
        if (!questionOnTest) {
            return json({ error: "Question not found in this paper" }, { status: 404 });
        }

        resolvedAttemptId = attempt.id;
        resolvedTestId = attempt.testId;
    } else {
        const existingQuestion = await prisma.question.findUnique({
            where: { id: questionId },
            select: {
                id: true,
                tests: { select: { testId: true }, take: 1 },
            },
        });
        if (!existingQuestion) {
            return json({ error: "Question not found" }, { status: 404 });
        }
        resolvedTestId = existingQuestion.tests[0]?.testId ?? null;
    }

    const existing = await prisma.importantQuestion.findUnique({
        where: { userId_questionId: { userId, questionId } },
        select: { attemptId: true, testId: true, note: true },
    });

    const saved = await prisma.importantQuestion.upsert({
        where: { userId_questionId: { userId, questionId } },
        create: {
            userId,
            questionId,
            attemptId: resolvedAttemptId ?? null,
            testId: resolvedTestId ?? null,
            note: noteProvided ? normalizedNote : null,
        },
        update: {
            ...(resolvedAttemptId !== undefined ? { attemptId: resolvedAttemptId } : {}),
            ...(resolvedTestId !== undefined && (!existing?.testId || resolvedAttemptId)
                ? { testId: resolvedTestId }
                : {}),
            ...(noteProvided ? { note: normalizedNote } : {}),
        },
        select: {
            questionId: true,
            attemptId: true,
            testId: true,
            note: true,
            createdAt: true,
            updatedAt: true,
        },
    });

    return json({
        ok: true,
        mark: {
            questionId: saved.questionId,
            attemptId: saved.attemptId,
            testId: saved.testId,
            note: saved.note,
            createdAt: saved.createdAt.toISOString(),
            updatedAt: saved.updatedAt.toISOString(),
        },
    });
}

export async function DELETE(req: Request) {
    const userId = await getAuthUserId();
    if (!userId) {
        return json({ error: "Unauthorized" }, { status: 401 });
    }

    const url = new URL(req.url);
    let questionId = url.searchParams.get("questionId");

    if (!questionId) {
        const body = await req.json().catch(() => null) as { questionId?: unknown } | null;
        if (typeof body?.questionId === "string") {
            questionId = body.questionId;
        }
    }

    const parsed = DeleteQuerySchema.safeParse({ questionId });
    if (!parsed.success) {
        return json({ error: "Valid questionId is required" }, { status: 400 });
    }

    await prisma.importantQuestion.deleteMany({
        where: {
            userId,
            questionId: parsed.data.questionId,
        },
    });

    return json({ ok: true, removed: true, questionId: parsed.data.questionId });
}
