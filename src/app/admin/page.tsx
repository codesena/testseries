import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/server/db";
import { getAuthUser } from "@/server/auth";
import { isAdminUsername } from "@/server/admin";
import { AdminNavigation } from "@/components/admin/AdminNavigation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function fmtDate(d: Date | null) {
    if (!d) return "—";
    try {
        return new Intl.DateTimeFormat("en-IN", {
            year: "numeric",
            month: "short",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            timeZone: "Asia/Kolkata",
        }).format(d);
    } catch {
        return d.toISOString();
    }
}

export default async function AdminPage() {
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
                                        <div className="hidden sm:block text-[11px] leading-tight" style={{ color: "var(--foreground)", opacity: 0.8 }}>
                                            Access-restricted dashboard
                                        </div>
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
                    <div className="rounded-2xl border p-4" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                        <div className="text-sm font-medium">Access denied</div>
                        <div className="mt-1 text-sm opacity-70">
                            Your account is not allowed to view admin reports.
                        </div>
                    </div>
                </main>
            </div>
        );
    }

    const [
        mainAttemptAgg,
        advancedAttemptAgg,
        mainPaperPairs,
        advancedPaperPairs,
        mainPaperCount,
        unreviewedMainCount,
        studentIssueCount,
        adminIssueCount,
    ] = await Promise.all([
        prisma.studentAttempt.groupBy({
            by: ["studentId"],
            _count: { _all: true },
            _max: { startTimestamp: true },
        }),
        prisma.examV2Attempt.groupBy({
            by: ["userId"],
            _count: { _all: true },
            _max: { startTimestamp: true },
        }),
        prisma.studentAttempt.groupBy({
            by: ["studentId", "testId"],
            _count: { _all: true },
        }),
        prisma.examV2Attempt.groupBy({
            by: ["userId", "examId"],
            _count: { _all: true },
        }),
        prisma.testSeries.count(),
        prisma.testSeries.count({ where: { reviewed: false } }),
        prisma.questionIssueReport.count(),
        prisma.adminQuestionIssueReport.count(),
    ]);
    const totalIssueReports = studentIssueCount + adminIssueCount;

    const statsByStudentId = new Map<string, { attemptCount: number; paperCount: number; lastAttemptAt: Date | null }>();

    for (const row of mainAttemptAgg) {
        statsByStudentId.set(row.studentId, {
            attemptCount: row._count._all,
            paperCount: 0,
            lastAttemptAt: row._max.startTimestamp,
        });
    }

    for (const row of advancedAttemptAgg) {
        const current = statsByStudentId.get(row.userId);
        if (!current) {
            statsByStudentId.set(row.userId, {
                attemptCount: row._count._all,
                paperCount: 0,
                lastAttemptAt: row._max.startTimestamp,
            });
            continue;
        }

        const currentTs = current.lastAttemptAt ? current.lastAttemptAt.getTime() : 0;
        const rowTs = row._max.startTimestamp ? row._max.startTimestamp.getTime() : 0;
        current.attemptCount += row._count._all;
        current.lastAttemptAt = rowTs > currentTs ? row._max.startTimestamp : current.lastAttemptAt;
    }

    for (const row of mainPaperPairs) {
        const current = statsByStudentId.get(row.studentId);
        if (!current) continue;
        current.paperCount += 1;
    }

    for (const row of advancedPaperPairs) {
        const current = statsByStudentId.get(row.userId);
        if (!current) continue;
        current.paperCount += 1;
    }

    const candidateRows = Array.from(statsByStudentId.entries())
        .map(([studentId, stats]) => ({ studentId, ...stats }))
        .sort((a, b) => {
            const aTs = a.lastAttemptAt ? a.lastAttemptAt.getTime() : 0;
            const bTs = b.lastAttemptAt ? b.lastAttemptAt.getTime() : 0;
            return bTs - aTs;
        });

    const studentIds = candidateRows.map((a) => a.studentId);
    const students = await prisma.user.findMany({
        where: { id: { in: studentIds } },
        select: { id: true, name: true, username: true },
    });
    const studentById = new Map(students.map((s) => [s.id, s] as const));

    return (
        <div className="min-h-screen flex flex-col">
            <AdminNavigation active="candidates" />

            <main className="max-w-5xl mx-auto w-full px-4 py-8">
                <div className="mb-6 grid gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border p-4" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                        <div className="text-xs opacity-60">Active candidates</div>
                        <div className="mt-1 text-xl font-semibold">{candidateRows.length}</div>
                    </div>
                    <Link
                        href="/admin/papers"
                        className="rounded-xl border p-4 ui-click block"
                        style={{ borderColor: "var(--border)", background: "var(--card)" }}
                    >
                        <div className="flex items-center justify-between gap-2 text-xs opacity-60">
                            <span>Main papers</span>
                            <span>Open →</span>
                        </div>
                        <div className="mt-1 flex items-baseline gap-2">
                            <span className="text-xl font-semibold">{mainPaperCount}</span>
                            {unreviewedMainCount > 0 ? (
                                <span className="text-xs text-tone-warning">· {unreviewedMainCount} awaiting review</span>
                            ) : null}
                        </div>
                    </Link>
                    <Link
                        href="/admin/issues"
                        className="rounded-xl border p-4 ui-click block"
                        style={{ borderColor: "var(--border)", background: "var(--card)" }}
                    >
                        <div className="flex items-center justify-between gap-2 text-xs opacity-60">
                            <span>Reported issues</span>
                            <span>Review →</span>
                        </div>
                        <div className="mt-1 text-xl font-semibold">{totalIssueReports}</div>
                    </Link>
                </div>

                <h1 className="text-2xl font-semibold">Candidates</h1>
                <div className="mt-2 text-sm opacity-70">Select a candidate to view papers and reports.</div>

                <div className="mt-6 grid gap-3">
                    {candidateRows.map((a) => {
                        const student = studentById.get(a.studentId);
                        const studentLabel = student
                            ? `${student.name} (${student.username})`
                            : a.studentId;
                        const paperCount = a.paperCount;
                        const lastAttemptAt = a.lastAttemptAt;

                        return (
                            <div
                                key={a.studentId}
                                className="rounded-2xl border p-4 shadow-sm"
                                style={{ borderColor: "var(--border)", background: "var(--card)" }}
                            >
                                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                                    <div className="min-w-0">
                                        <div className="font-medium leading-snug break-words">{studentLabel}</div>
                                        <div className="mt-1 text-xs opacity-60">
                                            {paperCount} paper{paperCount === 1 ? "" : "s"} · {a.attemptCount} attempt{a.attemptCount === 1 ? "" : "s"}
                                            {lastAttemptAt ? ` · Last ${fmtDate(lastAttemptAt)}` : ""}
                                        </div>
                                    </div>

                                    <div className="flex w-full sm:w-auto items-center gap-2 shrink-0">
                                        <Link
                                            href={`/admin/candidate/${a.studentId}`}
                                            className="inline-flex w-full sm:w-auto items-center justify-center h-9 rounded-full border px-3 text-xs whitespace-nowrap ui-click"
                                            style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                        >
                                            View papers
                                        </Link>
                                    </div>
                                </div>
                            </div>
                        );
                    })}

                    {candidateRows.length === 0 ? (
                        <div className="text-sm opacity-70">No candidates found.</div>
                    ) : null}
                </div>
            </main>
        </div>
    );
}
