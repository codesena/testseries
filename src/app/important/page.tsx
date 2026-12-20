import { redirect } from "next/navigation";
import { ImportantQuestionsClient } from "@/components/important/ImportantQuestionsClient";
import { isAdminUsername } from "@/server/admin";
import { getAuthUser } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function ImportantQuestionsPage() {
    const auth = await getAuthUser();
    if (!auth) redirect("/login");

    return <ImportantQuestionsClient isAdmin={isAdminUsername(auth.username)} />;
}
