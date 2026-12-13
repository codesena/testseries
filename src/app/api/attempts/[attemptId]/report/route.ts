import { prisma } from "@/server/db";
import { getAuthUser } from "@/server/auth";
import { isAdminUsername } from "@/server/admin";
import { isFinalAttemptStatus } from "@/server/attempt-access";
import { autoSubmitAttemptIfOverdue } from "@/server/attempt-finalize";
import { evaluateResponse } from "@/server/evaluate";
import { json } from "@/server/json";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ParamsSchema = z.object({ attemptId: z.string().uuid() });

function normalizeDisplayText(value: string) {
    let s = value.trim();

    // Common CSV/Notion artifacts
    if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
        s = s.slice(1, -1).trim();
    }

    // Convert control characters (often introduced by bad JSON-escape parsing like \t or \f)
    // back into literal backslash sequences so MathJax sees \tan / \frac instead of tabs/formfeeds.
    s = s.replace(/\u000c/g, "\\f"); // form feed
    s = s.replace(/\t/g, "\\t");
    s = s.replace(/\\n(?=[A-Z0-9([\[]|$)/g, "\n");

    // Minimal unescape for leftover artifacts (avoid \n -> newline, which can break LaTeX like \nu)
    s = s.replace(/\\\"/g, '"');
    s = s.replace(/\\'/g, "'");

    // If LaTeX delimiters are unbalanced, escape $ to avoid MathJax "Math input error".
    const dollarCount = (s.match(/\$/g) ?? []).length;
    if (dollarCount % 2 === 1) {
        s = s.replace(/\$/g, "\\$");
    }

    return s.trim();
}

function normalizeMaybeText(value: unknown): string {
    return typeof value === "string" ? normalizeDisplayText(value) : "";
}

function coerceQuestionOptions(value: unknown): Array<{ key: string; text: string; imageUrl: string | null; imageSvg: string | null }> {
    let parsed = value;

    if (typeof parsed === "string") {
        try {
            parsed = JSON.parse(parsed);
        } catch {
            return [];
        }
    }

    if (Array.isArray(parsed)) {
        const out: Array<{ key: string; text: string; imageUrl: string | null; imageSvg: string | null }> = [];
        for (const item of parsed) {
            if (!item || typeof item !== "object") continue;
            const maybeKey = (item as { key?: unknown }).key;
            if (typeof maybeKey !== "string") continue;
            const maybeText = (item as { text?: unknown }).text;
            const maybeImageUrl = (item as { imageUrl?: unknown }).imageUrl;
            const maybeImageSvg = (item as { imageSvg?: unknown }).imageSvg;
            out.push({
                key: maybeKey,
                text: normalizeMaybeText(maybeText),
                imageUrl: typeof maybeImageUrl === "string" ? maybeImageUrl.trim() : null,
                imageSvg: typeof maybeImageSvg === "string" ? maybeImageSvg : null,
            });
        }
        return out;
    }

    if (parsed && typeof parsed === "object") {
        return Object.entries(parsed as Record<string, unknown>).map(([key, raw]) => {
            if (typeof raw === "string") {
                return { key, text: normalizeDisplayText(raw), imageUrl: null as string | null, imageSvg: null as string | null };
            }

            if (raw && typeof raw === "object") {
                const maybeText = (raw as { text?: unknown }).text;
                const maybeImageUrl = (raw as { imageUrl?: unknown }).imageUrl;
                const maybeImageSvg = (raw as { imageSvg?: unknown }).imageSvg;
                return {
                    key,
                    text: normalizeMaybeText(maybeText),
                    imageUrl: typeof maybeImageUrl === "string" ? maybeImageUrl.trim() : null,
                    imageSvg: typeof maybeImageSvg === "string" ? maybeImageSvg : null,
                };
            }

            return { key, text: "", imageUrl: null as string | null, imageSvg: null as string | null };
        });
    }

    return [];
}

function isAttemptedAnswer(value: unknown): boolean {
    if (value == null) return false;
    if (typeof value === "string" && value.trim() === "") return false;
    if (Array.isArray(value) && value.length === 0) return false;
    return true;
}

export async function GET(
    req: Request,
    ctx: { params: Promise<{ attemptId: string }> },
) {
    const auth = await getAuthUser();
    if (!auth) {
        return json({ error: "Unauthorized" }, { status: 401 });
    }

    const adminReportMode =
        isAdminUsername(auth.username) && new URL(req.url).searchParams.get("adminMode") === "true";

    const params = ParamsSchema.safeParse(await ctx.params);
    if (!params.success) {
        return json({ error: "Invalid attempt id" }, { status: 400 });
    }

    const attempt = await prisma.studentAttempt.findFirst({
        where: adminReportMode
            ? { id: params.data.attemptId }
            : { id: params.data.attemptId, studentId: auth.userId },
        select: {
            id: true,
            studentId: true,
            status: true,
            overallScore: true,
            startTimestamp: true,
            endTimestamp: true,
            test: { select: { id: true, title: true, totalDurationMinutes: true, reviewed: true } },
            questionOrder: true,
            optionOrders: true,
            responses: {
                select: {
                    questionId: true,
                    selectedAnswer: true,
                    timeSpentSeconds: true,
                    paletteStatus: true,
                },
            },
            activities: {
                where: {
                    type: { in: ["QUESTION_LOAD", "NAVIGATE", "PALETTE_CLICK"] },
                },
                orderBy: { createdAt: "asc" },
                select: { type: true, questionId: true, createdAt: true },
            },
        },
    });

    if (!attempt || (!adminReportMode && !attempt.test.reviewed)) {
        return json({ error: "Attempt not found" }, { status: 404 });
    }

    const autoSubmitResult = await autoSubmitAttemptIfOverdue(prisma, {
        id: attempt.id,
        status: attempt.status,
        startTimestamp: attempt.startTimestamp,
        test: { totalDurationMinutes: attempt.test.totalDurationMinutes },
        responses: attempt.responses.map((r) => ({
            questionId: r.questionId,
            selectedAnswer: r.selectedAnswer,
        })),
    });

    if (!adminReportMode) {
        const latestStatus = autoSubmitResult.didAutoSubmit
            ? "AUTO_SUBMITTED"
            : attempt.status === "IN_PROGRESS"
                ? (await prisma.studentAttempt.findUnique({
                    where: { id: attempt.id },
                    select: { status: true },
                }))?.status ?? attempt.status
                : attempt.status;

        if (!isFinalAttemptStatus(latestStatus)) {
            return json({ error: "Report is available after submission" }, { status: 403 });
        }
    }

    const student = await prisma.user.findUnique({
        where: { id: attempt.studentId },
        select: { name: true },
    });

    const storedQuestionOrder = Array.isArray(attempt.questionOrder)
        ? (attempt.questionOrder as unknown[]).map(String)
        : [];

    // Prefer the test's defined order so questions are sequential by section,
    // even if older attempts stored a randomized order.
    let questionOrder = storedQuestionOrder;
    const testOrder = await prisma.testQuestion.findMany({
        where: { testId: attempt.test.id },
        orderBy: { orderIndex: "asc" },
        select: { questionId: true },
    });
    const testQuestionOrder = testOrder.map((x) => x.questionId);
    if (testQuestionOrder.length) {
        const storedSet = new Set(storedQuestionOrder);
        const allPresent = testQuestionOrder.every((qid) => storedSet.has(qid));
        if (allPresent) questionOrder = testQuestionOrder;
    }

    const questionIds = questionOrder.length ? questionOrder : attempt.responses.map((r) => r.questionId);
    const questions = await prisma.question.findMany({
        where: { id: { in: questionIds } },
        select: {
            id: true,
            topicName: true,
            questionText: true,
            imageUrls: true,
            imageSvg: true,
            options: true,
            correctAnswer: true,
            markingSchemeType: true,
            subject: { select: { name: true } },
        },
    });
    const byId = new Map(questions.map((q) => [q.id, q] as const));

    const [candidateIssueRows, adminIssueRows] = await Promise.all([
        prisma.questionIssueReport.findMany({
            where: {
                questionId: { in: questionIds },
                ...(adminReportMode ? {} : { attemptId: attempt.id }),
            },
            orderBy: { createdAt: "desc" },
            select: {
                id: true,
                questionId: true,
                attemptId: true,
                issue: true,
                details: true,
                createdAt: true,
                user: { select: { name: true, username: true } },
            },
        }),
        adminReportMode
            ? prisma.adminQuestionIssueReport.findMany({
                where: { questionId: { in: questionIds } },
                orderBy: { createdAt: "desc" },
                select: {
                    id: true,
                    questionId: true,
                    issue: true,
                    details: true,
                    createdAt: true,
                    user: { select: { name: true, username: true } },
                },
            })
            : Promise.resolve([]),
    ]);
    const issueReportsByQuestion = new Map<string, Array<{
        id: string;
        source: "candidate" | "admin";
        issue: string;
        details: string | null;
        createdAt: string;
        attemptId: string | null;
        reporterName: string | null;
        reporterUsername: string | null;
    }>>();
    for (const row of candidateIssueRows) {
        const reports = issueReportsByQuestion.get(row.questionId) ?? [];
        reports.push({
            id: String(row.id),
            source: "candidate",
            issue: row.issue,
            details: row.details,
            createdAt: row.createdAt.toISOString(),
            attemptId: row.attemptId,
            reporterName: row.user.name,
            reporterUsername: row.user.username,
        });
        issueReportsByQuestion.set(row.questionId, reports);
    }
    for (const row of adminIssueRows) {
        const reports = issueReportsByQuestion.get(row.questionId) ?? [];
        reports.push({
            id: `admin-${String(row.id)}`,
            source: "admin",
            issue: row.issue,
            details: row.details,
            createdAt: row.createdAt.toISOString(),
            attemptId: null,
            reporterName: row.user.name,
            reporterUsername: row.user.username,
        });
        issueReportsByQuestion.set(row.questionId, reports);
    }

    const responsesByQid = new Map(attempt.responses.map((r) => [r.questionId, r] as const));
    const reflectionRows = await prisma.attemptQuestionReflection.findMany({
        where: {
            attemptId: attempt.id,
        },
        select: {
            questionId: true,
            wrongReason: true,
            leftReason: true,
            slowReason: true,
            updatedAt: true,
        },
    });
    const reflectionsByQid = new Map<
        string,
        {
            wrongReason: string | null;
            leftReason: string | null;
            slowReason: string | null;
            savedAt: Date;
        }
    >();

    for (const row of reflectionRows) {
        reflectionsByQid.set(row.questionId, {
            wrongReason: row.wrongReason,
            leftReason: row.leftReason,
            slowReason: row.slowReason,
            savedAt: row.updatedAt,
        });
    }

    const subjectAgg: Record<
        string,
        {
            totalTimeSeconds: number;
            correct: number;
            incorrect: number;
            unattempted: number;
            netScore: number;
            netNegative: number;
        }
    > = {};

    const topicAgg: Record<string, { correct: number; total: number }> = {};

    let totalTimeSeconds = 0;
    let timeCorrect = 0;
    let timeIncorrect = 0;
    let timeUnattempted = 0;

    const perQuestionOrdered = questionIds.map((qid) => {
        const q = byId.get(qid);
        if (!q) return null;

        const r = responsesByQid.get(qid);
        const selectedAnswer = r?.selectedAnswer ?? null;
        const timeSpentSeconds = r?.timeSpentSeconds ?? 0;
        const paletteStatus = r?.paletteStatus ?? "NOT_VISITED";
        totalTimeSeconds += timeSpentSeconds;

        const marks = evaluateResponse({
            userAnswer: selectedAnswer,
            correctAnswer: q.correctAnswer,
            schemeType: q.markingSchemeType,
        });

        const attempted = isAttemptedAnswer(selectedAnswer);
        const correct = attempted && marks > 0;
        const reflection = reflectionsByQid.get(qid) ?? null;

        const subject = q.subject.name;
        subjectAgg[subject] ??= {
            totalTimeSeconds: 0,
            correct: 0,
            incorrect: 0,
            unattempted: 0,
            netScore: 0,
            netNegative: 0,
        };
        subjectAgg[subject].totalTimeSeconds += timeSpentSeconds;
        subjectAgg[subject].netScore += marks;
        if (marks < 0) {
            subjectAgg[subject].netNegative += Math.abs(marks);
        }
        if (!attempted) subjectAgg[subject].unattempted += 1;
        else if (correct) subjectAgg[subject].correct += 1;
        else subjectAgg[subject].incorrect += 1;

        const topicName = normalizeMaybeText(q.topicName) || "Unknown";
        topicAgg[topicName] ??= { correct: 0, total: 0 };
        topicAgg[topicName].total += 1;
        if (correct) topicAgg[topicName].correct += 1;

        if (correct) timeCorrect += timeSpentSeconds;
        else if (attempted) timeIncorrect += timeSpentSeconds;
        else timeUnattempted += timeSpentSeconds;

        const parsedOptions = coerceQuestionOptions(q.options);
        const parsedByKey = new Map(parsedOptions.map((o) => [o.key, o] as const));
        const fallbackOrder = parsedOptions.map((o) => o.key);
        // Keep report options in canonical order to match exam display.
        const order = fallbackOrder;
        const orderedOptions = order
            .map((k) => parsedByKey.get(k))
            .filter((o): o is { key: string; text: string; imageUrl: string | null; imageSvg: string | null } => Boolean(o));

        return {
            questionId: qid,
            subject,
            topicName,
            questionText: normalizeMaybeText(q.questionText),
            imageUrls: Array.isArray(q.imageUrls) ? (q.imageUrls as unknown[]).map(String) : null,
            imageSvg: q.imageSvg,
            options: orderedOptions,
            markingSchemeType: q.markingSchemeType,
            selectedAnswer,
            correctAnswer: q.correctAnswer,
            timeSpentSeconds,
            attempted,
            correct,
            paletteStatus,
            marks,
            issueReports: (issueReportsByQuestion.get(qid) ?? []).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
            reflection: reflection
                ? {
                    wrongReason: reflection.wrongReason,
                    leftReason: reflection.leftReason,
                    slowReason: reflection.slowReason,
                    savedAt: reflection.savedAt,
                }
                : null,
        };
    });

    const attemptPath = attempt.activities
        .filter((a) => a.questionId)
        .map((a) => ({
            type: a.type,
            questionId: a.questionId as string,
            at: a.createdAt,
        }));

    const topicAccuracy = Object.entries(topicAgg)
        .map(([topic, v]) => ({
            topic,
            accuracy: v.total === 0 ? 0 : v.correct / v.total,
            correct: v.correct,
            total: v.total,
        }))
        .sort((a, b) => a.accuracy - b.accuracy);

    const liveScore = perQuestionOrdered
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
        .reduce((sum, q) => sum + q.marks, 0);

    const effectiveStatus = autoSubmitResult.didAutoSubmit ? "AUTO_SUBMITTED" : attempt.status;
    // The report already recalculates each question using the current answer key.
    // Use that same total so a later answer-key correction is reflected here too.
    const effectiveScore = liveScore;

    return json({
        attempt: {
            id: attempt.id,
            studentId: attempt.studentId,
            studentName: student?.name ?? null,
            status: effectiveStatus,
            score: effectiveScore,
            startTimestamp: attempt.startTimestamp,
            endTimestamp: attempt.endTimestamp,
            test: {
                id: attempt.test.id,
                title: attempt.test.title,
                totalDurationMinutes: attempt.test.totalDurationMinutes,
            },
        },
        analytics: {
            subjectSummary: subjectAgg,
            totalTimeSeconds,
            timeOnCorrectSeconds: timeCorrect,
            timeOnIncorrectSeconds: timeIncorrect,
            timeOnUnattemptedSeconds: timeUnattempted,
            attemptPath,
            topicAccuracy,
            perQuestion: perQuestionOrdered.filter(Boolean),
        },
    });
}
