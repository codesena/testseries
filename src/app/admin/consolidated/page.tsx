import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/server/db";
import { getAuthUser } from "@/server/auth";
import { isAdminUsername } from "@/server/admin";
import { evaluateResponse } from "@/server/evaluate";
import { ConsolidatedReportView, type ConsolidatedReportData } from "@/components/admin/ConsolidatedReportView";
import { ConsolidatedFilterForm } from "@/components/admin/ConsolidatedFilterForm";
import { AdminNavigation } from "@/components/admin/AdminNavigation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function normalizeDisplayText(value: string) {
    let s = value.trim();

    if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
        s = s.slice(1, -1).trim();
    }

    s = s.replace(/\u000c/g, "\\f");
    s = s.replace(/\t/g, "\\t");
    s = s.replace(/\\"/g, '"');
    s = s.replace(/\\'/g, "'");

    const dollarCount = (s.match(/\$/g) ?? []).length;
    if (dollarCount % 2 === 1) s = s.replace(/\$/g, "\\$");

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

type SearchParams = Record<string, string | string[] | undefined>;

function readAttemptIds(searchParams: SearchParams): string[] {
    const raw = searchParams.attemptIds;

    if (Array.isArray(raw)) {
        return raw.flatMap((x) => x.split(",")).map((x) => x.trim()).filter(Boolean);
    }

    if (typeof raw === "string") {
        return raw.split(",").map((x) => x.trim()).filter(Boolean);
    }

    return [];
}

export default async function AdminConsolidatedPage(
    props: { searchParams: Promise<SearchParams> },
) {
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

                <main className="mx-auto box-border w-full min-w-0 max-w-5xl px-3 py-5 sm:px-4 sm:py-8">
                    <div className="rounded-2xl border p-4" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                        <div className="text-sm font-medium">Access denied</div>
                        <div className="mt-1 text-sm opacity-70">Your account is not allowed to view admin reports.</div>
                    </div>
                </main>
            </div>
        );
    }

    const searchParams = await props.searchParams;

    const tests = await prisma.testSeries.findMany({
        orderBy: { createdAt: "desc" },
        select: { id: true, title: true, createdAt: true },
    });

    const requestedTestId = typeof searchParams.testId === "string" ? searchParams.testId : "";
    const selectedTestId = tests.some((t) => t.id === requestedTestId)
        ? requestedTestId
        : (tests[0]?.id ?? "");

    const attemptsForSelectedTest = selectedTestId
        ? await prisma.studentAttempt.findMany({
            where: { testId: selectedTestId },
            orderBy: { startTimestamp: "desc" },
            take: 300,
            select: {
                id: true,
                studentId: true,
                status: true,
                overallScore: true,
                startTimestamp: true,
                endTimestamp: true,
            },
        })
        : [];

    const studentIdsForChoices = Array.from(new Set(attemptsForSelectedTest.map((a) => a.studentId)));
    const studentsForChoices = studentIdsForChoices.length
        ? await prisma.user.findMany({
            where: { id: { in: studentIdsForChoices } },
            select: { id: true, name: true, username: true },
        })
        : [];
    const studentById = new Map(studentsForChoices.map((s) => [s.id, s] as const));

    const attemptChoices = attemptsForSelectedTest.map((a) => {
        const s = studentById.get(a.studentId);
        return {
            id: a.id,
            studentName: s?.name ?? a.studentId,
            studentUsername: s?.username ?? "unknown",
            status: a.status,
            overallScore: a.overallScore,
            startTimestamp: a.startTimestamp,
            endTimestamp: a.endTimestamp,
        };
    });

    const requestedAttemptIds = readAttemptIds(searchParams);
    const allowedAttemptIds = new Set(attemptChoices.map((a) => a.id));
    const selectedAttemptIds = requestedAttemptIds.filter((id) => allowedAttemptIds.has(id));

    let consolidated: ConsolidatedReportData | null = null;

    if (selectedTestId && selectedAttemptIds.length > 0) {
        const selectedAttemptsRaw = await prisma.studentAttempt.findMany({
            where: { id: { in: selectedAttemptIds }, testId: selectedTestId },
            select: {
                id: true,
                studentId: true,
                status: true,
                overallScore: true,
                startTimestamp: true,
                endTimestamp: true,
                responses: {
                    select: {
                        questionId: true,
                        selectedAnswer: true,
                        timeSpentSeconds: true,
                        paletteStatus: true,
                    },
                },
            },
        });

        const selectedAttemptById = new Map(selectedAttemptsRaw.map((a) => [a.id, a] as const));
        const selectedAttempts = selectedAttemptIds
            .map((id) => selectedAttemptById.get(id))
            .filter((v): v is NonNullable<typeof v> => Boolean(v));

        const selectedStudentIds = Array.from(new Set(selectedAttempts.map((a) => a.studentId)));
        const selectedStudents = selectedStudentIds.length
            ? await prisma.user.findMany({
                where: { id: { in: selectedStudentIds } },
                select: { id: true, name: true, username: true },
            })
            : [];
        const selectedStudentById = new Map(selectedStudents.map((s) => [s.id, s] as const));

        const testOrder = await prisma.testQuestion.findMany({
            where: { testId: selectedTestId },
            orderBy: { orderIndex: "asc" },
            select: { questionId: true },
        });
        const questionOrder = testOrder.map((x) => x.questionId);

        const questions = questionOrder.length
            ? await prisma.question.findMany({
                where: { id: { in: questionOrder } },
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
            })
            : [];
        const questionById = new Map(questions.map((q) => [q.id, q] as const));

        const reflectionRows = await (
            prisma as unknown as {
                attemptQuestionReflection: {
                    findMany(args: {
                        where: { attemptId: { in: string[] } };
                        select: {
                            attemptId: true;
                            questionId: true;
                            wrongReason: true;
                            leftReason: true;
                            slowReason: true;
                            updatedAt: true;
                        };
                    }): Promise<Array<{
                        attemptId: string;
                        questionId: string;
                        wrongReason: string | null;
                        leftReason: string | null;
                        slowReason: string | null;
                        updatedAt: Date;
                    }>>;
                };
            }
        ).attemptQuestionReflection.findMany({
            where: {
                attemptId: { in: selectedAttempts.map((a) => a.id) },
            },
            select: {
                attemptId: true,
                questionId: true,
                wrongReason: true,
                leftReason: true,
                slowReason: true,
                updatedAt: true,
            },
        });

        const candidateIssueRows = await prisma.questionIssueReport.findMany({
            where: {
                attemptId: { in: selectedAttempts.map((a) => a.id) },
                questionId: { in: questionOrder },
            },
            orderBy: { createdAt: "desc" },
            select: {
                id: true,
                attemptId: true,
                questionId: true,
                issue: true,
                details: true,
                createdAt: true,
                user: { select: { name: true, username: true } },
            },
        });
        const adminIssueRows = await prisma.adminQuestionIssueReport.findMany({
            where: { questionId: { in: questionOrder } },
            orderBy: { createdAt: "desc" },
            select: {
                id: true,
                questionId: true,
                issue: true,
                details: true,
                createdAt: true,
                user: { select: { name: true, username: true } },
            },
        });

        const issuesByAttemptQuestion = new Map<string, Array<{
            id: string;
            source: "candidate";
            issue: string;
            details: string | null;
            createdAt: string;
            reporterName: string | null;
            reporterUsername: string | null;
        }>>();
        for (const row of candidateIssueRows) {
            const key = `${row.attemptId}::${row.questionId}`;
            const issues = issuesByAttemptQuestion.get(key) ?? [];
            issues.push({
                id: String(row.id),
                source: "candidate",
                issue: row.issue,
                details: row.details,
                createdAt: row.createdAt.toISOString(),
                reporterName: row.user.name,
                reporterUsername: row.user.username,
            });
            issuesByAttemptQuestion.set(key, issues);
        }
        const adminIssuesByQuestion = new Map<string, Array<{
            id: string;
            source: "admin";
            issue: string;
            details: string | null;
            createdAt: string;
            reporterName: string | null;
            reporterUsername: string | null;
        }>>();
        for (const row of adminIssueRows) {
            const issues = adminIssuesByQuestion.get(row.questionId) ?? [];
            issues.push({
                id: `admin-${String(row.id)}`,
                source: "admin",
                issue: row.issue,
                details: row.details,
                createdAt: row.createdAt.toISOString(),
                reporterName: row.user.name,
                reporterUsername: row.user.username,
            });
            adminIssuesByQuestion.set(row.questionId, issues);
        }

        const reflectionByAttemptQuestion = new Map<
            string,
            {
                wrongReason: string | null;
                leftReason: string | null;
                slowReason: string | null;
                savedAt: string;
            }
        >();

        for (const row of reflectionRows) {
            const key = `${row.attemptId}::${row.questionId}`;
            reflectionByAttemptQuestion.set(key, {
                wrongReason: row.wrongReason,
                leftReason: row.leftReason,
                slowReason: row.slowReason,
                savedAt: row.updatedAt.toISOString(),
            });
        }

        consolidated = {
            testId: selectedTestId,
            attempts: selectedAttempts.map((a) => {
                const s = selectedStudentById.get(a.studentId);
                return {
                    id: a.id,
                    studentId: a.studentId,
                    studentName: s?.name ?? a.studentId,
                    studentUsername: s?.username ?? "unknown",
                    status: a.status,
                    overallScore: a.overallScore,
                    startTimestamp: a.startTimestamp.toISOString(),
                    endTimestamp: a.endTimestamp ? a.endTimestamp.toISOString() : null,
                };
            }),
            questions: questionOrder.map((qid, idx) => {
                const q = questionById.get(qid);
                if (!q) {
                    return {
                        questionId: qid,
                        index: idx + 1,
                        subjectName: "Unknown",
                        topicName: "Unknown",
                        questionText: "Question not found",
                        imageUrls: null,
                        imageSvg: null,
                        markingSchemeType: "MAINS_SINGLE",
                        options: [],
                        correctAnswer: null,
                        adminIssueReports: [],
                        students: selectedAttempts.map((a) => ({
                            attemptId: a.id,
                            selectedAnswer: null,
                            attempted: false,
                            correct: false,
                            paletteStatus: "NOT_VISITED",
                            timeSpentSeconds: 0,
                            marks: 0,
                            issueReports: issuesByAttemptQuestion.get(`${a.id}::${qid}`) ?? [],
                            reflection: reflectionByAttemptQuestion.get(`${a.id}::${qid}`) ?? null,
                        })),
                    };
                }

                const parsedOptions = coerceQuestionOptions(q.options);

                return {
                    questionId: qid,
                    index: idx + 1,
                    subjectName: q.subject.name,
                    topicName: normalizeMaybeText(q.topicName) || "Unknown",
                    questionText: normalizeMaybeText(q.questionText),
                    imageUrls: Array.isArray(q.imageUrls) ? (q.imageUrls as unknown[]).map(String) : null,
                    imageSvg: q.imageSvg,
                    markingSchemeType: q.markingSchemeType,
                    options: parsedOptions,
                    correctAnswer: q.correctAnswer,
                    adminIssueReports: adminIssuesByQuestion.get(qid) ?? [],
                    students: selectedAttempts.map((a) => {
                        const response = a.responses.find((r) => r.questionId === qid);
                        const selectedAnswer = response?.selectedAnswer ?? null;
                        const attempted = isAttemptedAnswer(selectedAnswer);
                        const marks = evaluateResponse({
                            userAnswer: selectedAnswer,
                            correctAnswer: q.correctAnswer,
                            schemeType: q.markingSchemeType,
                        });
                        return {
                            attemptId: a.id,
                            selectedAnswer,
                            attempted,
                            correct: attempted && marks > 0,
                            paletteStatus: response?.paletteStatus ?? "NOT_VISITED",
                            timeSpentSeconds: response?.timeSpentSeconds ?? 0,
                            marks,
                            issueReports: issuesByAttemptQuestion.get(`${a.id}::${qid}`) ?? [],
                            reflection: reflectionByAttemptQuestion.get(`${a.id}::${qid}`) ?? null,
                        };
                    }),
                };
            }),
        };
    }

    return (
        <div className="min-h-screen flex flex-col">
            <AdminNavigation active="consolidated" />

            <main className="max-w-5xl mx-auto w-full px-4 py-8">
                <h1 className="text-2xl font-semibold">Consolidated Student Report</h1>
                <div className="mt-2 text-sm opacity-70">
                    Choose one paper and multiple student attempts to compare question-wise performance and reflections.
                </div>

                <ConsolidatedFilterForm
                    tests={tests.map((t) => ({
                        id: t.id,
                        title: t.title,
                        createdAt: t.createdAt.toISOString(),
                    }))}
                    selectedTestId={selectedTestId}
                    attemptChoices={attemptChoices.map((a) => ({
                        ...a,
                        startTimestamp: a.startTimestamp.toISOString(),
                        endTimestamp: a.endTimestamp ? a.endTimestamp.toISOString() : null,
                    }))}
                    selectedAttemptIds={selectedAttemptIds}
                />

                <div className="mt-6">
                    {consolidated ? (
                        <ConsolidatedReportView data={consolidated} />
                    ) : (
                        <div className="text-sm opacity-70">
                            Select a paper and at least one attempt to view consolidated report.
                        </div>
                    )}
                </div>
            </main>
        </div>
    );
}
