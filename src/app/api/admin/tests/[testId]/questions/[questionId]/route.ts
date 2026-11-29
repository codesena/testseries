import { getAuthUser } from "@/server/auth";
import { isAdminUsername } from "@/server/admin";
import { prisma } from "@/server/db";
import { json } from "@/server/json";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Params = z.object({ testId: z.string().uuid(), questionId: z.string().uuid() });

export async function DELETE(_req: Request, ctx: { params: Promise<{ testId: string; questionId: string }> }) {
    const auth = await getAuthUser();
    if (!auth) return json({ error: "Unauthorized" }, { status: 401 });
    if (!isAdminUsername(auth.username)) return json({ error: "Forbidden" }, { status: 403 });
    const params = Params.safeParse(await ctx.params);
    if (!params.success) return json({ error: "Invalid paper or question id" }, { status: 400 });

    const removed = await prisma.$transaction(async (tx) => {
        const link = await tx.testQuestion.findUnique({
            where: { testId_questionId: { testId: params.data.testId, questionId: params.data.questionId } },
            select: { testId: true, questionId: true },
        });
        if (!link) return false;
        await tx.testQuestion.delete({ where: { testId_questionId: link } });
        const remaining = await tx.testQuestion.findMany({ where: { testId: link.testId }, orderBy: [{ orderIndex: "asc" }, { questionId: "asc" }], select: { questionId: true } });
        for (const [orderIndex, item] of remaining.entries()) {
            await tx.testQuestion.update({ where: { testId_questionId: { testId: link.testId, questionId: item.questionId } }, data: { orderIndex } });
        }
        return true;
    });
    if (!removed) return json({ error: "Question is not in this paper" }, { status: 404 });
    return json({ ok: true, removedQuestionId: params.data.questionId });
}
