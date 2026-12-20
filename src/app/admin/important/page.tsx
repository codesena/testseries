import { redirect } from "next/navigation";
import { ImportantQuestionsClient } from "@/components/important/ImportantQuestionsClient";
import { isAdminUsername } from "@/server/admin";
import { getAuthUser } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function AdminImportantQuestionsPage({
    searchParams,
}: {
    searchParams: Promise<{ studentId?: string }>;
}) {
    const auth = await getAuthUser();
    if (!auth) redirect("/login");
    if (!isAdminUsername(auth.username)) redirect("/important");

    const { studentId } = await searchParams;

    return (
        <ImportantQuestionsClient
            isAdmin
            adminMode
            initialStudentId={studentId && studentId.trim() ? studentId.trim() : "all"}
        />
    );
}
