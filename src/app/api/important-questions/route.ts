import { prisma } from "@/server/db";
import { getAuthUser } from "@/server/auth";
import { isAdminUsername } from "@/server/admin";
import { evaluateResponse } from "@/server/evaluate";
import { json } from "@/server/json";
import { coerceQuestionOptions, normalizeMaybeText } from "@/lib/question-display";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UpsertSchema = z.object({
    questionId: z.string().uuid(),
    attemptId: z.string().uuid().optional().nullable(),
    studentId: z.string().uuid().optional().nullable(),
    note: z.string().max(4000).optional().nullable(),
});

const DeleteQuerySchema = z.object({
    questionId: z.string().uuid(),
    studentId: z.string().uuid().optional().nullable(),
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

export async function GET(req: Request) {
    const auth = await getAuthUser();
    if (!auth) {
        return json({ error: "Unauthorized" }, { status: 401 });
    }

    const isAdmin = isAdminUsername(auth.username);
    const adminMode = isAdmin && new URL(req.url).searchParams.get("adminMode") === "true";

    const [marks, allUsers] = await Promise.all([
        prisma.importantQuestion.findMany({
            where: adminMode ? undefined : { userId: auth.userId },
            orderBy: { updatedAt: "desc" },
            select: {
                userId: true,
                questionId: true,
                attemptId: true,
                testId: true,
                note: true,
                createdAt: true,
                updatedAt: true,
                user: {
                    select: {
                        id: true,
                        name: true,
                        username: true,
                    },
                },
                attempt: {
                    select: {
                        id: true,
                        testId: true,
                        status: true,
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
        }),
        adminMode
            ? prisma.user.findMany({
                orderBy: { name: "asc" },
                select: { id: true, name: true, username: true },
            })
            : Promise.resolve([]),
    ]);

    const markCountByUser = new Map<string, number>();
    for (const m of marks) {
        markCountByUser.set(m.userId, (markCountByUser.get(m.userId) ?? 0) + 1);
    }

    const students = adminMode
        ? allUsers
            .map((u) => ({
                id: u.id,
                name: u.name,
                username: u.username,
                count: markCountByUser.get(u.id) ?? 0,
            }))
            .sort((a, b) => {
                if (b.count !== a.count) return b.count - a.count;
                return a.name.localeCompare(b.name);
            })
        : undefined;

    if (marks.length === 0) {
        return json({ items: [], ...(adminMode ? { students } : {}) });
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
                    paletteStatus: true,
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
        const hasAttempt = m.attemptId != null;
        const selectedAnswer = resp?.selectedAnswer ?? null;
        const timeSpentSeconds = hasAttempt ? (resp?.timeSpentSeconds ?? 0) : null;
        const paletteStatus = hasAttempt ? (resp?.paletteStatus ?? "NOT_VISITED") : null;
        const attempted = hasAttempt ? isAttemptedAnswer(selectedAnswer) : null;
        const marksAwarded = hasAttempt
            ? evaluateResponse({
                userAnswer: selectedAnswer,
                correctAnswer: q.correctAnswer,
                schemeType: q.markingSchemeType,
            })
            : null;
        const correct = hasAttempt ? Boolean(attempted && (marksAwarded ?? 0) > 0) : null;

        return {
            studentId: m.userId,
            studentName: m.user.name,
            studentUsername: m.user.username,
            questionId: m.questionId,
            attemptId: m.attemptId,
            attemptStartedAt: m.attempt?.startTimestamp.toISOString() ?? null,
            attemptEndedAt: m.attempt?.endTimestamp?.toISOString() ?? null,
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
            paletteStatus,
            attempted,
            correct,
            marks: marksAwarded,
            timeSpentSeconds,
        };
    });

    return json({ items, ...(adminMode ? { students } : {}) });
}

export async function POST(req: Request) {
    const auth = await getAuthUser();
    if (!auth) {
        return json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = UpsertSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) {
        return json(
            { error: "Invalid request", details: body.error.flatten() },
            { status: 400 },
        );
    }

    const isAdmin = isAdminUsername(auth.username);
    const { questionId, attemptId, studentId } = body.data;
    const targetUserId = isAdmin && studentId ? studentId : auth.userId;
    const noteProvided = body.data.note !== undefined;
    const normalizedNote = normalizeNote(body.data.note);

    let resolvedAttemptId: string | null | undefined = undefined;
    let resolvedTestId: string | null | undefined = undefined;

    if (attemptId) {
        const attempt = await prisma.studentAttempt.findFirst({
            where: { id: attemptId, studentId: targetUserId },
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
        where: { userId_questionId: { userId: targetUserId, questionId } },
        select: { attemptId: true, testId: true, note: true },
    });

    const saved = await prisma.importantQuestion.upsert({
        where: { userId_questionId: { userId: targetUserId, questionId } },
        create: {
            userId: targetUserId,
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
            userId: true,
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
            studentId: saved.userId,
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
    const auth = await getAuthUser();
    if (!auth) {
        return json({ error: "Unauthorized" }, { status: 401 });
    }

    const isAdmin = isAdminUsername(auth.username);
    const url = new URL(req.url);
    let questionId = url.searchParams.get("questionId");
    let studentId = url.searchParams.get("studentId");

    if (!questionId || (!studentId && req.headers.get("content-type")?.includes("application/json"))) {
        const body = await req.json().catch(() => null) as { questionId?: unknown; studentId?: unknown } | null;
        if (!questionId && typeof body?.questionId === "string") {
            questionId = body.questionId;
        }
        if (!studentId && typeof body?.studentId === "string") {
            studentId = body.studentId;
        }
    }

    const parsed = DeleteQuerySchema.safeParse({
        questionId,
        studentId: studentId || undefined,
    });
    if (!parsed.success) {
        return json({ error: "Valid questionId is required" }, { status: 400 });
    }

    const targetUserId = isAdmin && parsed.data.studentId ? parsed.data.studentId : auth.userId;

    await prisma.importantQuestion.deleteMany({
        where: {
            userId: targetUserId,
            questionId: parsed.data.questionId,
        },
    });

    return json({ ok: true, removed: true, studentId: targetUserId, questionId: parsed.data.questionId });
}
