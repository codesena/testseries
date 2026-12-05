import { getAdminUsernames, isAdminUsername } from "@/server/admin";
import { getAuthUser } from "@/server/auth";
import { prisma } from "@/server/db";
import { json } from "@/server/json";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
    const auth = await getAuthUser();
    if (!auth) return json({ error: "Unauthorized" }, { status: 401 });
    if (!isAdminUsername(auth.username)) return json({ error: "Forbidden" }, { status: 403 });

    const url = new URL(req.url);
    const query = (url.searchParams.get("q") ?? "").trim();
    const excludeUserId = (url.searchParams.get("excludeUserId") ?? "").trim();
    if (query.length === 1) return json({ candidates: [] });

    const candidates = await prisma.user.findMany({
        where: {
            ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
            username: { notIn: getAdminUsernames() },
            ...(query.length >= 2
                ? {
                    OR: [
                        { name: { contains: query, mode: "insensitive" as const } },
                        { username: { contains: query, mode: "insensitive" as const } },
                    ],
                }
                : {}),
        },
        orderBy: [{ name: "asc" }, { username: "asc" }],
        select: { id: true, name: true, username: true },
    });

    return json({ candidates });
}
