import Link from "next/link";
import { redirect } from "next/navigation";
import {
    getAssessmentLabel,
    getTestSeriesVariant,
} from "@/lib/assessment";
import {
    SlimPageHeader,
    getSlimHeaderPillStyle,
    slimHeaderPillClassName,
} from "@/components/common/SlimPageHeader";
import { prisma } from "@/server/db";
import { getAuthUser } from "@/server/auth";
import { isAdminUsername } from "@/server/admin";
import { evaluateResponse } from "@/server/evaluate";
import { CandidateAttemptsClient } from "@/components/admin/CandidateAttemptsClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function hasAnswer(value: unknown): boolean {
    if (value == null) return false;
    if (typeof value === "string") return value.trim() !== "";
    if (Array.isArray(value)) return value.length > 0;
    return true;
}

export default async function AdminCandidateTestPage(
    props: { params: Promise<{ userId: string; testId: string }> },
) {
    const auth = await getAuthUser();
    if (!auth) redirect("/login");
    if (!isAdminUsername(auth.username)) {
        return (
            <div className="min-h-screen flex flex-col">
                <SlimPageHeader
                    badgeLabel="A"
                    title="Admin"
                    actions={
                        <Link
                            href="/"
                            className={slimHeaderPillClassName}
                            style={getSlimHeaderPillStyle()}
                        >
                            Home
                        </Link>
                    }
                />

                <main className="max-w-5xl mx-auto w-full px-4 py-8">
                    <div className="rounded-2xl border p-4" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                        <div className="text-sm font-medium">Access denied</div>
                        <div className="mt-1 text-sm opacity-70">Your account is not allowed to view admin reports.</div>
                    </div>
                </main>
            </div>
        );
    }

    const { userId, testId } = await props.params;

    const candidate = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true, username: true },
    });

    const test = await prisma.testSeries.findUnique({
        where: { id: testId },
        select: { id: true, title: true, isAdvancedFormat: true },
    });

    const attempts = await prisma.studentAttempt.findMany({
        where: { studentId: userId, testId },
        orderBy: { startTimestamp: "desc" },
        select: {
            id: true,
            status: true,
            overallScore: true,
            startTimestamp: true,
            endTimestamp: true,
            responses: { select: { questionId: true, selectedAnswer: true, timeSpentSeconds: true } },
            _count: { select: { activities: true, issueReports: true } },
        },
    });

    // Recalculate submitted attempts against the paper's current answer keys.
    // Fetch all needed keys in one query rather than calling the report API once per attempt.
    const submittedAttempts = attempts.filter((attempt) => attempt.status !== "IN_PROGRESS");
    const answeredQuestionIds = Array.from(new Set(
        submittedAttempts.flatMap((attempt) => attempt.responses.map((response) => response.questionId)),
    ));
    const scoringQuestions = answeredQuestionIds.length > 0
        ? await prisma.question.findMany({
            where: { id: { in: answeredQuestionIds } },
            select: { id: true, correctAnswer: true, markingSchemeType: true },
        })
        : [];
    const scoringQuestionById = new Map(scoringQuestions.map((question) => [question.id, question] as const));

    const attemptRows = attempts.map((a) => {
        const responseCount = a.responses.length;
        const answeredCount = a.responses.reduce(
            (acc, r) => acc + (hasAnswer(r.selectedAnswer) ? 1 : 0),
            0,
        );
        const totalTimeSeconds = a.responses.reduce(
            (acc, r) => acc + (r.timeSpentSeconds ?? 0),
            0,
        );
        const displayedScore = a.status === "IN_PROGRESS"
            ? a.overallScore
            : a.responses.reduce((score, response) => {
                const question = scoringQuestionById.get(response.questionId);
                if (!question) return score;
                return score + evaluateResponse({
                    userAnswer: response.selectedAnswer,
                    correctAnswer: question.correctAnswer,
                    schemeType: question.markingSchemeType,
                });
            }, 0);

        return {
            id: a.id,
            status: a.status,
            overallScore: displayedScore,
            startTimestamp: a.startTimestamp.toISOString(),
            endTimestamp: a.endTimestamp ? a.endTimestamp.toISOString() : null,
            responseCount,
            answeredCount,
            totalTimeSeconds,
            activityCount: a._count.activities,
            issueCount: a._count.issueReports,
        };
    });

    const candidateLabel = candidate ? `${candidate.name} (${candidate.username})` : userId;
    const testTitle = test?.title ?? testId;
    const variant = getTestSeriesVariant(test?.isAdvancedFormat ?? false);

    return (
        <div className="min-h-screen flex flex-col">
            <SlimPageHeader
                badgeLabel={variant === "main" ? "M" : "A"}
                title={`${getAssessmentLabel(variant)} Attempts`}
                subtitle="Inspect candidate attempts and reports for this paper."
                actions={
                    <>
                        <Link
                            href={`/admin/candidate/${userId}`}
                            className={slimHeaderPillClassName}
                            style={getSlimHeaderPillStyle()}
                        >
                            Papers
                        </Link>
                        <Link
                            href="/admin"
                            className={slimHeaderPillClassName}
                            style={getSlimHeaderPillStyle()}
                        >
                            Admin
                        </Link>
                        <span
                            className={slimHeaderPillClassName}
                            style={getSlimHeaderPillStyle("accent")}
                        >
                            Attempts
                        </span>
                    </>
                }
            />

            <main className="max-w-5xl mx-auto w-full px-4 py-8">
                <section className="rounded-2xl border p-5 sm:p-6" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                    <h1 className="text-2xl font-semibold">Attempts</h1>
                    <div className="mt-2 text-sm opacity-70">{candidateLabel}</div>
                    <div className="mt-1 text-sm opacity-70">{testTitle}</div>

                    <CandidateAttemptsClient
                        initialAttempts={attemptRows}
                        candidateId={userId}
                        candidateLabel={candidateLabel}
                        testTitle={testTitle}
                        reportHrefTemplate={`/admin/candidate/${userId}/test/${testId}/attempt/{attemptId}/report`}
                        liveScoreApiTemplate="/api/attempts/{attemptId}/report?adminMode=true"
                    />
                </section>
            </main>
        </div>
    );
}
