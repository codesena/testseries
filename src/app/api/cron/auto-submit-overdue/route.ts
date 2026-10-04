import { prisma } from "@/server/db";
import { autoSubmitAttemptIfOverdue } from "@/server/attempt-finalize";
import { json } from "@/server/json";
import type { Prisma } from "@prisma/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function unauthorized() {
    return json({ error: "Unauthorized" }, { status: 401 });
}

export async function POST(req: Request) {
    const secret = process.env.CRON_SECRET;
    if (!secret) {
        return json(
            { error: "CRON_SECRET is not set" },
            { status: 500 },
        );
    }

    const got = req.headers.get("x-cron-secret") ?? "";
    if (got !== secret) return unauthorized();

    const now = new Date();

    const attempts = await prisma.studentAttempt.findMany({
        where: { status: "IN_PROGRESS" },
        orderBy: { startTimestamp: "asc" },
        take: 200,
        select: {
            id: true,
            status: true,
            startTimestamp: true,
            test: { select: { totalDurationMinutes: true } },
        },
    });

    const overdueAttempts = attempts.filter((attempt) => {
        const durationSeconds = Math.max(0, Math.floor(attempt.test.totalDurationMinutes * 60));
        return now.getTime() >= attempt.startTimestamp.getTime() + durationSeconds * 1000;
    });
    const responsesByAttempt = new Map<
        string,
        { questionId: string; selectedAnswer: Prisma.JsonValue | null }[]
    >();

    if (overdueAttempts.length > 0) {
        for (const attempt of overdueAttempts) {
            responsesByAttempt.set(attempt.id, []);
        }

        const responses = await prisma.questionResponse.findMany({
            where: { attemptId: { in: overdueAttempts.map((attempt) => attempt.id) } },
            select: { attemptId: true, questionId: true, selectedAnswer: true },
        });
        for (const response of responses) {
            const attemptResponses = responsesByAttempt.get(response.attemptId) ?? [];
            attemptResponses.push({
                questionId: response.questionId,
                selectedAnswer: response.selectedAnswer,
            });
            responsesByAttempt.set(response.attemptId, attemptResponses);
        }
    }

    let checked = 0;
    let submitted = 0;

    for (const attempt of attempts) {
        checked += 1;
        const res = await autoSubmitAttemptIfOverdue(
            prisma,
            {
                ...attempt,
                responses: responsesByAttempt.get(attempt.id),
            },
            now,
        );
        if (res.didAutoSubmit) submitted += 1;
    }

    return json({ ok: true, checked, submitted, now: now.toISOString() });
}
