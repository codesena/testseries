import { getAuthUser } from "@/server/auth";
import { isAdminUsername } from "@/server/admin";
import { json } from "@/server/json";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
    const auth = await getAuthUser();
    if (!auth) return json({ error: "Unauthorized" }, { status: 401 });
    if (!isAdminUsername(auth.username)) return json({ error: "Forbidden" }, { status: 403 });

    return json(
        {
            error: "Image uploading has been disabled. Paste inline SVG markup in imageSvg instead.",
        },
        { status: 410 },
    );
}
