import { z } from "zod";
import { getAuthUser } from "@/server/auth";
import { isAdminUsername } from "@/server/admin";
import {
    AssessmentAttemptError,
    deleteAssessmentAttempt,
    transferAssessmentAttempt,
} from "@/server/assessment/attempts";
import { json } from "@/server/json";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ParamsSchema = z.object({ attemptId: z.string().uuid() });
const TransferSchema = z.object({ userId: z.string().uuid() });

async function getAdminError() {
    const auth = await getAuthUser();
    if (!auth) return json({ error: "Unauthorized" }, { status: 401 });
    if (!isAdminUsername(auth.username)) return json({ error: "Forbidden" }, { status: 403 });
    return null;
}

export async function DELETE(
    _req: Request,
    ctx: { params: Promise<{ attemptId: string }> },
) {
    const adminError = await getAdminError();
    if (adminError) return adminError;

    const params = ParamsSchema.safeParse(await ctx.params);
    if (!params.success) {
        return json({ error: "Invalid attempt id" }, { status: 400 });
    }

    try {
        const deleted = await deleteAssessmentAttempt(params.data.attemptId);
        return json({
            ok: true,
            deleted,
        });
    } catch (error) {
        if (error instanceof AssessmentAttemptError) {
            return json({ error: error.message }, { status: error.status });
        }

        throw error;
    }
}

export async function PATCH(
    req: Request,
    ctx: { params: Promise<{ attemptId: string }> },
) {
    const adminError = await getAdminError();
    if (adminError) return adminError;

    const params = ParamsSchema.safeParse(await ctx.params);
    if (!params.success) return json({ error: "Invalid attempt id" }, { status: 400 });

    let body: unknown;
    try {
        body = await req.json();
    } catch {
        return json({ error: "Invalid request body" }, { status: 400 });
    }
    const payload = TransferSchema.safeParse(body);
    if (!payload.success) return json({ error: "A valid target candidate is required" }, { status: 400 });

    try {
        const transferred = await transferAssessmentAttempt(params.data.attemptId, payload.data.userId);
        return json({ ok: true, transferred });
    } catch (error) {
        if (error instanceof AssessmentAttemptError) {
            return json({ error: error.message }, { status: error.status });
        }
        throw error;
    }
}
