import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/server/db";
import { getAuthUser } from "@/server/auth";
import { isAdminUsername } from "@/server/admin";
import { IssueReportsClient } from "@/components/admin/IssueReportsClient";
import { AdminNavigation } from "@/components/admin/AdminNavigation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function coerceImageUrls(value: unknown): string[] | null {
    if (!Array.isArray(value)) return null;
    return value.map(String).map((item) => item.trim()).filter(Boolean);
}

export default async function AdminIssueReportsPage() {
    const auth = await getAuthUser();
    if (!auth) redirect("/login");

    if (!isAdminUsername(auth.username)) {
        return (
            <div className="min-h-screen flex flex-col">
                <header
                    className="sticky top-0 z-50 border-b backdrop-blur-md"
                    style={{
                        borderColor: "var(--border)",
                        background: "color-mix(in srgb, var(--background) 88%, transparent)",
                    }}
                >
                    <div className="max-w-5xl mx-auto px-3 sm:px-4 py-1.5">
                        <div className="rounded-xl border px-3 py-2" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                            <div className="flex items-center justify-between gap-3">
                                <div className="min-w-0 flex items-center gap-2">
                                    <div
                                        className="inline-flex h-7 w-7 items-center justify-center rounded-full border text-[11px] font-semibold shrink-0"
                                        style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                    >
                                        A
                                    </div>
                                    <div className="min-w-0">
                                        <div className="text-sm sm:text-base font-semibold leading-none">Admin Panel</div>
                                    </div>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                    <Link
                                        href="/"
                                        className="inline-flex items-center justify-center h-8 rounded-full border px-2.5 text-[11px] whitespace-nowrap ui-click"
                                        style={{ borderColor: "var(--border)", background: "transparent" }}
                                    >
                                        Home
                                    </Link>
                                </div>
                            </div>
                        </div>
                    </div>
                </header>

                <main className="max-w-5xl mx-auto w-full px-4 py-8">
                    <div
                        className="rounded-2xl border p-4"
                        style={{ borderColor: "var(--border)", background: "var(--card)" }}
                    >
                        <div className="text-sm font-medium">Access denied</div>
                        <div className="mt-1 text-sm opacity-70">
                            Your account is not allowed to view admin reports.
                        </div>
                    </div>
                </main>
            </div>
        );
    }

    const reports = await prisma.questionIssueReport.findMany({
        orderBy: { createdAt: "desc" },
        take: 200,
        select: {
            id: true,
            createdAt: true,
            issue: true,
            details: true,
            attemptId: true,
            questionId: true,
            user: { select: { id: true, name: true, username: true } },
            attempt: {
                select: {
                    studentId: true,
                    test: { select: { id: true, title: true } },
                },
            },
            question: {
                select: {
                    id: true,
                    topicName: true,
                    questionText: true,
                    imageUrls: true,
                    imageSvg: true,
                    options: true,
                    subject: { select: { name: true } },
                },
            },
        },
    });

    const adminReports = await prisma.adminQuestionIssueReport.findMany({
        orderBy: { createdAt: "desc" },
        take: 200,
        select: {
            id: true,
            createdAt: true,
            issue: true,
            details: true,
            questionId: true,
            user: { select: { id: true, name: true, username: true } },
            question: {
                select: {
                    id: true,
                    topicName: true,
                    questionText: true,
                    imageUrls: true,
                    imageSvg: true,
                    options: true,
                    subject: { select: { name: true } },
                },
            },
        },
    });

    const attemptOwnerIds = Array.from(
        new Set(
            reports
                .map((r) => r.attempt?.studentId)
                .filter((id): id is string => Boolean(id)),
        ),
    );
    const attemptOwners = attemptOwnerIds.length
        ? await prisma.user.findMany({
            where: { id: { in: attemptOwnerIds } },
            select: { id: true, name: true, username: true },
        })
        : [];
    const attemptOwnerById = new Map(attemptOwners.map((u) => [u.id, u] as const));

    const reportedQuestionIds = Array.from(
        new Set([
            ...reports.map((r) => String(r.questionId)),
            ...adminReports.map((r) => String(r.questionId)),
        ]),
    );
    const questionPaperLinks = reportedQuestionIds.length
        ? await prisma.testQuestion.findMany({
            where: { questionId: { in: reportedQuestionIds } },
            select: {
                questionId: true,
                test: { select: { id: true, title: true } },
            },
        })
        : [];
    const papersByQuestionId = new Map<string, Array<{ id: string; title: string }>>();
    for (const row of questionPaperLinks) {
        const list = papersByQuestionId.get(row.questionId) ?? [];
        if (!list.some((p) => p.id === row.test.id)) {
            list.push({ id: row.test.id, title: row.test.title });
            papersByQuestionId.set(row.questionId, list);
        }
    }

    const groupByQuestionId = new Map<
        string,
        {
            questionId: string;
            subjectName: string | null;
            topicName: string | null;
            questionText: string | null;
            imageUrls: string[] | null;
            imageSvg: string | null;
            options: unknown;
            papers: Array<{ id: string; title: string }>;
            reports: Array<{
                id: string;
                createdAt: string;
                issue: string;
                details: string | null;
                attemptId: string | null;
                reporterName: string | null;
                reporterUsername: string | null;
                reporterId: string | null;
                attemptOwnerName: string | null;
                attemptOwnerUsername: string | null;
                attemptOwnerId: string | null;
                testId: string | null;
                testTitle: string | null;
                source: "student" | "admin";
            }>;
            latestCreatedAt: string;
        }
    >();

    for (const r of reports) {
        const qid = String(r.questionId);
        const existing = groupByQuestionId.get(qid);
        const createdAtIso = r.createdAt.toISOString();

        const reportItem = {
            id: String(r.id),
            createdAt: createdAtIso,
            issue: r.issue,
            details: r.details,
            attemptId: r.attemptId,
            reporterName: r.user?.name ?? null,
            reporterUsername: r.user?.username ?? null,
            reporterId: r.user?.id ?? null,
            attemptOwnerName: r.attempt?.studentId
                ? (attemptOwnerById.get(r.attempt.studentId)?.name ?? null)
                : null,
            attemptOwnerUsername: r.attempt?.studentId
                ? (attemptOwnerById.get(r.attempt.studentId)?.username ?? null)
                : null,
            attemptOwnerId: r.attempt?.studentId ?? null,
            testId: r.attempt?.test?.id ?? null,
            testTitle: r.attempt?.test?.title ?? null,
            source: "student" as const,
        };

        if (!existing) {
            groupByQuestionId.set(qid, {
                questionId: qid,
                subjectName: r.question?.subject?.name ?? null,
                topicName: r.question?.topicName ?? null,
                questionText: r.question?.questionText ?? null,
                imageUrls: coerceImageUrls(r.question?.imageUrls),
                imageSvg: r.question?.imageSvg ?? null,
                options: r.question?.options ?? null,
                papers: papersByQuestionId.get(qid) ?? [],
                reports: [reportItem],
                latestCreatedAt: createdAtIso,
            });
        } else {
            existing.reports.push(reportItem);
            if (createdAtIso > existing.latestCreatedAt) {
                existing.latestCreatedAt = createdAtIso;
            }
        }
    }

    for (const r of adminReports) {
        const qid = String(r.questionId);
        const existing = groupByQuestionId.get(qid);
        const createdAtIso = r.createdAt.toISOString();

        const reportItem = {
            id: `admin-${String(r.id)}`,
            createdAt: createdAtIso,
            issue: r.issue,
            details: r.details,
            attemptId: null,
            reporterName: r.user?.name ?? null,
            reporterUsername: r.user?.username ?? null,
            reporterId: r.user?.id ?? null,
            attemptOwnerName: null,
            attemptOwnerUsername: null,
            attemptOwnerId: null,
            testId: null,
            testTitle: null,
            source: "admin" as const,
        };

        if (!existing) {
            groupByQuestionId.set(qid, {
                questionId: qid,
                subjectName: r.question?.subject?.name ?? null,
                topicName: r.question?.topicName ?? null,
                questionText: r.question?.questionText ?? null,
                imageUrls: coerceImageUrls(r.question?.imageUrls),
                imageSvg: r.question?.imageSvg ?? null,
                options: r.question?.options ?? null,
                papers: papersByQuestionId.get(qid) ?? [],
                reports: [reportItem],
                latestCreatedAt: createdAtIso,
            });
        } else {
            existing.reports.push(reportItem);
            if (createdAtIso > existing.latestCreatedAt) {
                existing.latestCreatedAt = createdAtIso;
            }
        }
    }

    const groups = Array.from(groupByQuestionId.values()).sort((a, b) =>
        b.latestCreatedAt.localeCompare(a.latestCreatedAt),
    );

    return (
        <div className="min-h-screen flex flex-col">
            <AdminNavigation active="issues" />

            <main className="max-w-5xl mx-auto w-full px-4 py-8">
                <h1 className="text-2xl font-semibold">Reported questions</h1>
                <div className="mt-2 text-sm opacity-70">
                    Shows the latest question issue reports submitted by students.
                </div>

                <div className="mt-6">
                    <IssueReportsClient groups={groups} />
                </div>
            </main>
        </div>
    );
}
