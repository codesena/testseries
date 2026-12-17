import Link from "next/link";
import { redirect } from "next/navigation";
import {
    getAssessmentAdminPaperPath,
    getAssessmentLabel,
    getTestSeriesVariant,
} from "@/lib/assessment";
import { prisma } from "@/server/db";
import { getAuthUser } from "@/server/auth";
import { isAdminUsername } from "@/server/admin";
import { NewPaperJsonButton } from "@/components/admin/NewPaperJsonButton";
import { PaperMetadataEditor } from "@/components/admin/PaperMetadataEditor";
import { AdminNavigation } from "@/components/admin/AdminNavigation";
import { PaperDeleteButton } from "@/components/admin/PaperDeleteButton";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function fmtDate(d: Date) {
    try {
        return new Intl.DateTimeFormat("en-IN", {
            dateStyle: "medium",
            timeStyle: "short",
            timeZone: "Asia/Kolkata",
        }).format(d);
    } catch {
        return d.toISOString();
    }
}

export default async function AdminPapersPage() {
    const auth = await getAuthUser();
    if (!auth) redirect("/login");
    if (!isAdminUsername(auth.username)) redirect("/");

    const [tests, advancedPapers] = await Promise.all([
        prisma.testSeries.findMany({
            orderBy: { createdAt: "desc" },
            select: {
                id: true,
                title: true,
                isAdvancedFormat: true,
                reviewed: true,
                source: true,
                createdAt: true,
                _count: { select: { questions: true } },
            },
        }),
        prisma.examV2.findMany({
            orderBy: { createdAt: "desc" },
            select: {
                id: true,
                title: true,
                code: true,
                isActive: true,
                createdAt: true,
                reviewed: true,
                source: true,
                _count: { select: { subjects: true } },
                subjects: {
                    select: {
                        sections: {
                            select: {
                                blocks: {
                                    select: {
                                        questions: { select: { id: true } },
                                    },
                                },
                            },
                        },
                    },
                },
            },
        }),
    ]);

    const [mainPaperCandidates, advancedPaperCandidates] = await Promise.all([
        prisma.studentAttempt.groupBy({
            by: ["testId", "studentId"],
            where: {
                testId: { in: tests.map((test) => test.id) },
                status: { in: ["SUBMITTED", "AUTO_SUBMITTED"] },
            },
        }),
        prisma.examV2Attempt.groupBy({
            by: ["examId", "userId"],
            where: {
                examId: { in: advancedPapers.map((paper) => paper.id) },
                status: { in: ["SUBMITTED", "AUTO_SUBMITTED"] },
            },
        }),
    ]);

    const candidateIds = Array.from(new Set([
        ...mainPaperCandidates.map((attempt) => attempt.studentId),
        ...advancedPaperCandidates.map((attempt) => attempt.userId),
    ]));
    const candidates = candidateIds.length > 0
        ? await prisma.user.findMany({
            where: { id: { in: candidateIds } },
            select: { id: true, name: true, username: true },
        })
        : [];
    const candidateById = new Map(candidates.map((candidate) => [candidate.id, candidate] as const));

    const mainCandidatesByPaper = new Map<string, typeof candidates>();
    for (const attempt of mainPaperCandidates) {
        const candidate = candidateById.get(attempt.studentId);
        if (!candidate) continue;
        const paperCandidates = mainCandidatesByPaper.get(attempt.testId) ?? [];
        paperCandidates.push(candidate);
        mainCandidatesByPaper.set(attempt.testId, paperCandidates);
    }

    const advancedCandidatesByPaper = new Map<string, typeof candidates>();
    for (const attempt of advancedPaperCandidates) {
        const candidate = candidateById.get(attempt.userId);
        if (!candidate) continue;
        const paperCandidates = advancedCandidatesByPaper.get(attempt.examId) ?? [];
        paperCandidates.push(candidate);
        advancedCandidatesByPaper.set(attempt.examId, paperCandidates);
    }

    for (const paperCandidates of [...mainCandidatesByPaper.values(), ...advancedCandidatesByPaper.values()]) {
        paperCandidates.sort((a, b) => a.name.localeCompare(b.name));
    }

    return (
        <div className="min-h-screen flex flex-col">
            <AdminNavigation active="papers" />

            <main className="max-w-5xl mx-auto w-full px-4 py-8">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                    <div>
                        <h1 className="text-2xl font-semibold">Papers</h1>
                        <div className="mt-1 text-sm opacity-70">
                            Create or open a paper to edit questions in JSON/code with inline SVG diagrams.
                        </div>
                    </div>
                    <NewPaperJsonButton />
                </div>

                <div className="mt-6 grid gap-3">
                    {tests.map((t) => {
                        const variant = getTestSeriesVariant(t.isAdvancedFormat);
                        return (
                            <div key={t.id} className="rounded-2xl border p-4 sm:p-5" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                                <div className="grid gap-4 md:grid-cols-[minmax(180px,0.8fr)_minmax(0,1.6fr)] lg:grid-cols-[minmax(180px,0.9fr)_minmax(0,1.6fr)_auto] lg:items-center">
                                    <div className="min-w-0">
                                        <div className="font-medium leading-snug break-words">{t.title}</div>
                                        <div className="mt-1 text-xs opacity-60">
                                            {getAssessmentLabel(variant)} · {t._count.questions} question{t._count.questions === 1 ? "" : "s"} · Created {fmtDate(t.createdAt)}
                                        </div>
                                    </div>
                                    <div className="min-w-0">
                                        <PaperMetadataEditor paperId={t.id} paperType="main" reviewed={t.reviewed} source={t.source} />
                                        <PaperCandidateDropdown
                                            paperId={t.id}
                                            paperType="main"
                                            candidates={mainCandidatesByPaper.get(t.id) ?? []}
                                        />
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2 md:col-span-2 md:justify-self-end lg:col-span-1 lg:flex-col lg:items-end lg:justify-self-auto">
                                        <Link
                                            href={getAssessmentAdminPaperPath(variant, t.id)}
                                            className="inline-flex h-9 w-full items-center justify-center rounded-full border px-3 text-xs font-medium whitespace-nowrap ui-click md:w-auto"
                                            style={{
                                                borderColor: "rgba(59, 130, 246, 0.5)",
                                                background: "linear-gradient(135deg, rgba(37,99,235,0.95), rgba(14,165,233,0.9))",
                                                color: "#e0f2fe",
                                            }}
                                        >
                                            Open paper
                                        </Link>
                                        <Link
                                            href={`/admin/consolidated?testId=${t.id}`}
                                            className="inline-flex h-9 w-full items-center justify-center rounded-full border px-3 text-xs whitespace-nowrap ui-click md:w-auto"
                                            style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                        >
                                            Consolidated
                                        </Link>
                                        <PaperDeleteButton endpoint={`/api/admin/tests/${t.id}`} paperTitle={t.title} />
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                    {advancedPapers.map((p) => {
                        const questionCount = p.subjects.reduce(
                            (accSub, sub) =>
                                accSub +
                                sub.sections.reduce(
                                    (accSec, sec) => accSec + sec.blocks.reduce((accBlk, blk) => accBlk + blk.questions.length, 0),
                                    0,
                                ),
                            0,
                        );

                        return (
                            <div key={`adv-${p.id}`} className="rounded-2xl border p-4 sm:p-5" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                                <div className="grid gap-4 md:grid-cols-[minmax(180px,0.8fr)_minmax(0,1.6fr)] lg:grid-cols-[minmax(180px,0.9fr)_minmax(0,1.6fr)_auto] lg:items-center">
                                    <div className="min-w-0">
                                        <div className="font-medium leading-snug break-words">{p.title}</div>
                                        <div className="mt-1 text-xs opacity-60">
                                            {getAssessmentLabel("advancedV2")} · {p.code}{p.isActive ? "" : " · Inactive"} · {questionCount} question{questionCount === 1 ? "" : "s"} · Created {fmtDate(p.createdAt)}
                                        </div>
                                    </div>
                                    <div className="min-w-0">
                                        <PaperMetadataEditor paperId={p.id} paperType="advanced" reviewed={p.reviewed} source={p.source} />
                                        <PaperCandidateDropdown
                                            paperId={p.id}
                                            paperType="advanced"
                                            candidates={advancedCandidatesByPaper.get(p.id) ?? []}
                                        />
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2 md:col-span-2 md:justify-self-end lg:col-span-1 lg:flex-col lg:items-end lg:justify-self-auto">
                                        <Link
                                            href={getAssessmentAdminPaperPath("advancedV2", p.id)}
                                            className="inline-flex h-9 w-full items-center justify-center rounded-full border px-3 text-xs whitespace-nowrap ui-click md:w-auto"
                                            style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                        >
                                            Open paper
                                        </Link>
                                        <PaperDeleteButton endpoint={`/api/v2/admin/exams/${p.id}`} paperTitle={p.title} />
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                    {tests.length === 0 && advancedPapers.length === 0 ? (
                        <div className="text-sm opacity-70">No papers found.</div>
                    ) : null}
                </div>

            </main>
        </div>
    );
}

function PaperCandidateDropdown({
    paperId,
    paperType,
    candidates,
}: {
    paperId: string;
    paperType: "main" | "advanced";
    candidates: Array<{ id: string; name: string; username: string }>;
}) {
    const route = paperType === "main" ? "test" : "advance";

    return (
        <details className="mt-3 max-w-xl rounded-xl border" style={{ borderColor: "var(--border)" }}>
            <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-3 text-xs ui-click">
                <span className="font-medium">Candidates who submitted</span>
                <span className="rounded-full border px-2 py-1 opacity-75" style={{ borderColor: "var(--border)" }}>
                    {candidates.length}
                </span>
                <span aria-hidden="true" className="opacity-60">⌄</span>
            </summary>
            <div className="flex flex-wrap gap-2 border-t p-3" style={{ borderColor: "var(--border)" }}>
                {candidates.length > 0 ? candidates.map((candidate) => (
                    <Link
                        key={candidate.id}
                        href={`/admin/candidate/${candidate.id}/${route}/${paperId}?from=papers`}
                        className="inline-flex max-w-full items-center rounded-full border px-3 py-1.5 text-xs ui-click"
                        style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                        title={`${candidate.name} (${candidate.username})`}
                    >
                        <span className="truncate">{candidate.name} · {candidate.username}</span>
                    </Link>
                )) : (
                    <span className="text-xs opacity-60">No submitted attempts yet.</span>
                )}
            </div>
        </details>
    );
}
