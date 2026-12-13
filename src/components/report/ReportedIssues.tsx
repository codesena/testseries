import { formatDateTimeIST } from "@/lib/time";

export type ReportedIssue = {
    id: string;
    source: "candidate" | "admin";
    issue: string;
    details: string | null;
    createdAt: string;
    attemptId?: string | null;
    reporterName?: string | null;
    reporterUsername?: string | null;
};

export function ReportedIssues({
    reports,
    adminMode = false,
}: {
    reports: ReportedIssue[];
    adminMode?: boolean;
}) {
    if (!reports.length) return null;

    return (
        <section
            className="mt-4 min-w-0 rounded-xl border p-3"
            style={{ borderColor: "rgba(245, 158, 11, 0.45)", background: "rgba(245, 158, 11, 0.08)" }}
            aria-label="Reported issues"
        >
            <div className="text-sm font-semibold">Reported issue{reports.length === 1 ? "" : "s"}</div>
            <div className="mt-2 grid min-w-0 gap-2">
                {reports.map((report) => (
                    <article key={report.id} className="min-w-0 rounded-lg border p-2.5" style={{ borderColor: "var(--border)" }}>
                        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
                            <div className="min-w-0 break-words text-sm font-medium">{report.issue}</div>
                            <time className="shrink-0 text-xs opacity-65" dateTime={report.createdAt}>
                                {formatDateTimeIST(report.createdAt)}
                            </time>
                        </div>
                        {report.details ? <p className="mt-1 whitespace-pre-wrap break-words text-sm opacity-85">{report.details}</p> : null}
                        {adminMode ? (
                            <div className="mt-1 break-words text-xs opacity-60">
                                {report.source === "candidate" ? "Candidate report" : "Admin note"}
                                {report.reporterName ? ` · ${report.reporterName}` : ""}
                                {report.reporterUsername ? ` (${report.reporterUsername})` : ""}
                                {report.attemptId ? ` · Attempt ${report.attemptId.slice(0, 8)}` : ""}
                            </div>
                        ) : null}
                    </article>
                ))}
            </div>
        </section>
    );
}
