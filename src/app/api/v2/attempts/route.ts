import { getAuthUserId } from "@/server/auth";
import { json } from "@/server/json";
import {
    AssessmentAttemptError,
    createV2AssessmentAttempt,
} from "@/server/assessment/attempts";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CreateAttemptSchema = z.object({
    examId: z.string().uuid(),
    clientOffsetMs: z.number().int().min(-86_400_000).max(86_400_000).optional(),
});

export async function POST(req: Request) {
    const userId = await getAuthUserId();
    if (!userId) {
        return json({ error: "Unauthorized" }, { status: 401 });
    }

    const parsed = CreateAttemptSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
        return json(
            { error: "Invalid request", details: parsed.error.flatten() },
            { status: 400 },
        );
    }

    try {
        const created = await createV2AssessmentAttempt(
            userId,
            parsed.data.examId,
            parsed.data.clientOffsetMs,
        );

        return json({
            attempt: created.v2Attempt,
            attemptId: created.attemptId,
            attemptPath: created.attemptPath,
            reportPath: created.reportPath,
            variant: created.variant,
            resumedExisting: created.resumedExisting,
        }, { status: created.resumedExisting ? 200 : 201 });
    } catch (error) {
        if (error instanceof AssessmentAttemptError) {
            return json({ error: error.message }, { status: error.status });
        }

        throw error;
    }
}
