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
import { AdminNavigation } from "@/components/admin/AdminNavigation";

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

    const tests = await prisma.testSeries.findMany({
        orderBy: { createdAt: "desc" },
        select: {
            id: true,
            title: true,
            isAdvancedFormat: true,
            createdAt: true,
            _count: { select: { questions: true } },
        },
    });

    const advancedPapers = await prisma.examV2.findMany({
        where: { isActive: true },
        orderBy: { createdAt: "desc" },
        select: {
            id: true,
            title: true,
            code: true,
            createdAt: true,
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
    });

    return (
        <div className="min-h-screen flex flex-col">
            <AdminNavigation active="papers" />

            <main className="max-w-5xl mx-auto w-full px-4 py-8">
                <div>
                    <h1 className="text-2xl font-semibold">Papers</h1>
                    <div className="mt-3"><NewPaperJsonButton /></div>
                </div>
                <div className="mt-2 text-sm opacity-70">Select a paper to open the paper view.</div>

                <div className="mt-6 grid gap-3">
                    {tests.map((t) => (
                        <div key={t.id} className="rounded-2xl border p-4" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                            {(() => {
                                const variant = getTestSeriesVariant(t.isAdvancedFormat);
                                return (
                                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                                        <div className="min-w-0">
                                            <div className="font-medium leading-snug break-words">{t.title}</div>
                                            <div className="mt-1 text-xs opacity-60">
                                                {getAssessmentLabel(variant)} · {t._count.questions} question{t._count.questions === 1 ? "" : "s"} · Created {fmtDate(t.createdAt)}
                                            </div>
                                        </div>
                                        <Link
                                            href={getAssessmentAdminPaperPath(variant, t.id)}
                                            className="inline-flex w-full sm:w-auto items-center justify-center h-9 rounded-full border px-3 text-xs whitespace-nowrap ui-click"
                                            style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                        >
                                            Open paper
                                        </Link>
                                    </div>
                                );
                            })()}
                        </div>
                    ))}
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
                            <div key={`adv-${p.id}`} className="rounded-2xl border p-4" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                                    <div className="min-w-0">
                                        <div className="font-medium leading-snug break-words">{p.title}</div>
                                        <div className="mt-1 text-xs opacity-60">
                                            {getAssessmentLabel("advancedV2")} · {p.code} · {questionCount} question{questionCount === 1 ? "" : "s"} · Created {fmtDate(p.createdAt)}
                                        </div>
                                    </div>
                                    <Link
                                        href={getAssessmentAdminPaperPath("advancedV2", p.id)}
                                        className="inline-flex w-full sm:w-auto items-center justify-center h-9 rounded-full border px-3 text-xs whitespace-nowrap ui-click"
                                        style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                                    >
                                        Open paper
                                    </Link>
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
