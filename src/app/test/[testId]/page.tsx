import Link from "next/link";
import { notFound } from "next/navigation";
import {
    getAssessmentAdminPaperPath,
    getAssessmentAttemptPath,
    getAssessmentHistoryPath,
    getAssessmentLabel,
    getAssessmentReportPath,
    getTestSeriesVariant,
} from "@/lib/assessment";
import { SlimPageHeader, getSlimHeaderPillStyle, slimHeaderPillClassName } from "@/components/common/SlimPageHeader";
import { ThemeIconToggle } from "@/components/home/ThemeIconToggle";
import { prisma } from "@/server/db";
import { getAuthUser } from "@/server/auth";
import { isAdminUsername } from "@/server/admin";
import { StartAttemptButton } from "@/components/StartAttemptButton";

export const dynamic = "force-dynamic";

export default async function TestStartPage({
    params,
}: {
    params: Promise<{ testId: string }>;
}) {
    const { testId } = await params;
    const test = await prisma.testSeries.findUnique({
        where: { id: testId, reviewed: true },
        select: {
            id: true,
            title: true,
            totalDurationMinutes: true,
            isAdvancedFormat: true,
            _count: { select: { questions: true } },
        },
    });

    if (!test) return notFound();

    const variant = getTestSeriesVariant(test.isAdvancedFormat);
    const auth = await getAuthUser();
    const userId = auth?.userId ?? null;
    const isAdmin = isAdminUsername(auth?.username);
    const homeHref = isAdmin ? "/?view=student" : "/";
    const papersHref = `${homeHref}#tests`;

    const [activeAttempt, attemptCount, latestFinishedAttempt] = userId
        ? await Promise.all([
            prisma.studentAttempt.findFirst({
                where: { studentId: userId, testId: test.id, status: "IN_PROGRESS" },
                orderBy: { startTimestamp: "desc" },
                select: { id: true },
            }),
            prisma.studentAttempt.count({
                where: { studentId: userId, testId: test.id },
            }),
            prisma.studentAttempt.findFirst({
                where: {
                    studentId: userId,
                    testId: test.id,
                    status: { in: ["SUBMITTED", "AUTO_SUBMITTED"] },
                },
                orderBy: { startTimestamp: "desc" },
                select: { id: true, overallScore: true },
            }),
        ])
        : [null, 0, null];

    return (
        <div className="min-h-screen flex flex-col">
            <SlimPageHeader
                badgeLabel={variant === "main" ? "M" : "A"}
                title={getAssessmentLabel(variant)}
                subtitle="Review instructions, then begin when ready."
                actions={
                    <>
                        <Link
                            href={papersHref}
                            className={slimHeaderPillClassName}
                            style={getSlimHeaderPillStyle()}
                        >
                            ← Papers
                        </Link>
                        {attemptCount > 0 ? (
                            <Link
                                href={getAssessmentHistoryPath(variant, test.id)}
                                className={slimHeaderPillClassName}
                                style={getSlimHeaderPillStyle()}
                            >
                                History ({attemptCount})
                            </Link>
                        ) : null}
                        {isAdmin ? (
                            <Link
                                href={getAssessmentAdminPaperPath(variant, test.id)}
                                className={slimHeaderPillClassName}
                                style={getSlimHeaderPillStyle("ghost")}
                            >
                                Open in Admin
                            </Link>
                        ) : null}
                        <ThemeIconToggle />
                    </>
                }
            />

            <main className="max-w-5xl mx-auto w-full px-4 pt-8 pb-16">
                <section className="rounded-2xl border p-5 sm:p-6" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                    <h1 className="text-2xl font-semibold leading-snug">{test.title}</h1>

                    <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px]">
                        <span
                            className="inline-flex items-center justify-center h-7 rounded-full border px-2.5 whitespace-nowrap"
                            style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                        >
                            {getAssessmentLabel(variant)}
                        </span>
                        <span className="opacity-60">{test._count.questions} questions</span>
                        <span className="opacity-60">⏱ {test.totalDurationMinutes} minutes</span>
                        {attemptCount > 0 ? (
                            <span className="opacity-60">
                                Attempted {attemptCount}x
                                {latestFinishedAttempt?.overallScore != null ? ` · Latest score ${latestFinishedAttempt.overallScore}` : ""}
                            </span>
                        ) : null}
                    </div>

                    <div
                        className="mt-6 rounded-2xl border p-4"
                        style={{ borderColor: "var(--border)", background: "color-mix(in srgb, var(--muted) 55%, transparent)" }}
                    >
                        {activeAttempt ? (
                            <div className="mb-3 rounded-xl border p-3 text-sm" style={{ borderColor: "rgba(59,130,246,0.45)", background: "color-mix(in srgb, #2563eb 10%, transparent)" }}>
                                You have a paper in progress. Resume it to continue; a new attempt will be available after submission.
                            </div>
                        ) : null}
                        <div className="font-medium">Instructions</div>
                        <ul className="mt-2 text-sm opacity-80 list-disc pl-5 space-y-1">
                            <li>Use the Enter Fullscreen button inside the exam header when ready.</li>
                            <li>Navigation uses a question palette + subject tabs.</li>
                            <li>Auto-save/heartbeat runs periodically; offline attempts are queued.</li>
                            <li>Tab switches and fullscreen exits are logged.</li>
                        </ul>
                    </div>

                    <div className="mt-6 flex flex-wrap items-center gap-3">
                        {activeAttempt ? (
                            <Link
                                href={getAssessmentAttemptPath(variant, activeAttempt.id)}
                                className="inline-flex items-center justify-center h-10 rounded-full border px-4 text-sm font-semibold whitespace-nowrap ui-click"
                                style={{ borderColor: "rgba(59, 130, 246, 0.5)", background: "linear-gradient(135deg, rgba(37,99,235,0.95), rgba(14,165,233,0.9))", color: "#e0f2fe" }}
                            >
                                Resume current paper
                            </Link>
                        ) : (
                            <StartAttemptButton
                                testId={test.id}
                                isAdvancedFormat={test.isAdvancedFormat}
                                label={attemptCount > 0 ? "Retake Paper" : "Start Paper"}
                            />
                        )}
                        {!activeAttempt && latestFinishedAttempt ? (
                            <Link
                                href={getAssessmentReportPath(variant, latestFinishedAttempt.id)}
                                className="inline-flex items-center justify-center h-10 rounded-full border px-4 text-sm font-medium whitespace-nowrap ui-click"
                                style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                            >
                                Latest report
                            </Link>
                        ) : null}
                        <Link
                            href={papersHref}
                            className="inline-flex items-center justify-center h-10 rounded-full border px-4 text-sm whitespace-nowrap ui-click"
                            style={{ borderColor: "var(--border)", background: "transparent" }}
                        >
                            ← Back to papers
                        </Link>
                    </div>
                </section>
            </main>
        </div>
    );
}
