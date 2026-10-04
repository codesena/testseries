import { prisma } from "@/server/db";
import { PaletteStatus } from "@prisma/client";
import { getAuthUserId } from "@/server/auth";
import { json } from "@/server/json";
import { autoSubmitAttemptIfOverdue } from "@/server/attempt-finalize";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ParamsSchema = z.object({ attemptId: z.string().uuid() });

const UpsertResponseSchema = z.object({
    questionId: z.string().uuid(),
    selectedAnswer: z.any().nullable().optional(),
    paletteStatus: z.nativeEnum(PaletteStatus),
    timeDeltaSeconds: z.number().int().min(0).max(60 * 60).default(0),
    action: z
        .enum(["SAVE_NEXT", "MARK_REVIEW_NEXT", "CLEAR_RESPONSE", "NAVIGATE", "TIME_SYNC"])
        .default("NAVIGATE"),
});

export async function POST(
    req: Request,
    ctx: { params: Promise<{ attemptId: string }> },
) {
    const userId = await getAuthUserId();
    if (!userId) {
        return json({ error: "Unauthorized" }, { status: 401 });
    }

    const params = ParamsSchema.safeParse(await ctx.params);
    if (!params.success) {
        return json({ error: "Invalid attempt id" }, { status: 400 });
    }

    const body = UpsertResponseSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) {
        return json(
            { error: "Invalid request", details: body.error.flatten() },
            { status: 400 },
        );
    }

    const { attemptId } = params.data;
    const { questionId, selectedAnswer, paletteStatus, timeDeltaSeconds, action } =
        body.data;

    const attempt = await prisma.studentAttempt.findFirst({
        where: { id: attemptId, studentId: userId },
        select: {
            id: true,
            status: true,
            startTimestamp: true,
            test: { select: { totalDurationMinutes: true } },
        },
    });
    if (!attempt) {
        return json({ error: "Attempt not found" }, { status: 404 });
    }

    const auto = await autoSubmitAttemptIfOverdue(prisma, attempt, new Date());
    if (auto.didAutoSubmit || attempt.status !== "IN_PROGRESS") {
        return json({ error: "Attempt submitted" }, { status: 409 });
    }

    const response = await prisma.questionResponse.upsert({
        where: { attemptId_questionId: { attemptId, questionId } },
        update: {
            selectedAnswer: selectedAnswer === undefined ? undefined : selectedAnswer,
            paletteStatus,
            timeSpentSeconds: { increment: timeDeltaSeconds },
            lastUpdated: new Date(),
        },
        create: {
            attemptId,
            questionId,
            selectedAnswer: selectedAnswer === undefined ? null : selectedAnswer,
            paletteStatus,
            timeSpentSeconds: timeDeltaSeconds,
        },
        select: {
            questionId: true,
            selectedAnswer: true,
            paletteStatus: true,
            timeSpentSeconds: true,
            lastUpdated: true,
        },
    });

    // Periodic time syncs update the response total but are not navigation
    // events, so avoid writing a redundant activity row for each heartbeat.
    if (action !== "TIME_SYNC") {
        await prisma.activityLog.create({
            data: {
                attemptId,
                questionId,
                type: action,
                payload: { paletteStatus, timeDeltaSeconds },
            },
        });
    }

    return json({ response });
}
