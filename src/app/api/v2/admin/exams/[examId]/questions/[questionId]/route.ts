import { z } from "zod";
import { prisma } from "@/server/db";
import { json } from "@/server/json";
import { ensureAdminGate } from "@/server/exam-v2/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Params = z.object({ examId: z.string().uuid(), questionId: z.string().uuid() });

export async function DELETE(_req: Request, ctx: { params: Promise<{ examId: string; questionId: string }> }) {
    const gate = await ensureAdminGate();
    if (!gate.ok) return gate.res;
    const params = Params.safeParse(await ctx.params);
    if (!params.success) return json({ error: "Invalid exam or question id" }, { status: 400 });

    const question = await prisma.examV2Question.findFirst({
        where: {
            id: params.data.questionId,
            block: { section: { examSubject: { examId: params.data.examId } } },
        },
        select: { id: true, _count: { select: { responses: true } } },
    });
    if (!question) return json({ error: "Question is not in this paper" }, { status: 404 });
    if (question._count.responses > 0) {
        return json({ error: "This question has recorded candidate answers, so it cannot be deleted without losing attempt history." }, { status: 409 });
    }

    await prisma.$transaction(async (tx) => {
        // Keep attempt event history while detaching events from the removed question.
        await tx.examV2AttemptEvent.updateMany({ where: { questionId: question.id }, data: { questionId: null } });
        await tx.examV2Question.delete({ where: { id: question.id } });
    });
    return json({ ok: true, removedQuestionId: question.id });
}
