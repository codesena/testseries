import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function normalizeConnectionString(raw: string): string {
    try {
        const url = new URL(raw);
        if (url.searchParams.has("uselibpqcompat")) return raw;
        const sslMode = url.searchParams.get("sslmode")?.toLowerCase();
        if (sslMode === "require" || sslMode === "prefer" || sslMode === "verify-ca") {
            url.searchParams.set("sslmode", "verify-full");
            return url.toString();
        }
        return raw;
    } catch {
        return raw;
    }
}

function createPrismaClient() {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
        throw new Error("DATABASE_URL is required to initialize PrismaClient");
    }

    const maxConnections =
        Number(process.env.DB_POOL_MAX) || (process.env.VERCEL ? 2 : 5);

    const adapter = new PrismaPg({
        connectionString: normalizeConnectionString(connectionString),
        max: maxConnections,
        idleTimeoutMillis: 5_000,
        connectionTimeoutMillis: 15_000,
        allowExitOnIdle: true,
        keepAlive: true,
    });
    return new PrismaClient({
        adapter,
        log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
    });
}

export const prisma = new Proxy({} as PrismaClient, {
    get(_target, prop) {
        if (!globalForPrisma.prisma) {
            globalForPrisma.prisma = createPrismaClient();
        }
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return (globalForPrisma.prisma as any)[prop];
    },
});
