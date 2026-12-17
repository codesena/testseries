import Link from "next/link";
import { getAuthUser } from "@/server/auth";
import { isAdminUsername } from "@/server/admin";
import { ResetPasswordForm } from "@/components/auth/ResetPasswordForm";
import {
    SlimPageHeader,
    getSlimHeaderPillStyle,
    slimHeaderPillClassName,
} from "@/components/common/SlimPageHeader";
import { ThemeIconToggle } from "@/components/home/ThemeIconToggle";

export const dynamic = "force-dynamic";

export default async function ResetPasswordPage(props: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const auth = await getAuthUser();
    const isAdmin = isAdminUsername(auth?.username);
    const searchParams = await props.searchParams;
    const from = typeof searchParams.from === "string" ? searchParams.from : "";

    const backHref = !auth
        ? "/login"
        : isAdmin
            ? from === "student"
                ? "/?view=student"
                : "/admin"
            : "/";
    const backLabel = !auth
        ? "← Login"
        : isAdmin
            ? from === "student"
                ? "← Student view"
                : "← Admin panel"
            : "← Home";

    return (
        <div className="min-h-screen flex flex-col">
            <SlimPageHeader
                badgeLabel={isAdmin ? "A" : "J"}
                title="Reset Password"
                subtitle="Update your account password using your username."
                maxWidthClassName="max-w-md"
                actions={
                    <>
                        <Link
                            href={backHref}
                            className={slimHeaderPillClassName}
                            style={getSlimHeaderPillStyle()}
                        >
                            {backLabel}
                        </Link>
                        <ThemeIconToggle />
                    </>
                }
            />

            <main className="max-w-md mx-auto w-full px-4 py-8">
                <section
                    className="rounded-2xl border p-5 sm:p-6"
                    style={{ borderColor: "var(--border)", background: "var(--card)" }}
                >
                    <h1 className="text-2xl font-semibold">Reset Password</h1>
                    <div className="mt-2 text-sm opacity-70">
                        Reset using your username (mobile number).
                    </div>

                    <ResetPasswordForm
                        defaultUsername={auth?.username ?? ""}
                        backHref={backHref}
                        backLabel={backLabel}
                        isLoggedIn={Boolean(auth)}
                    />
                </section>
            </main>
        </div>
    );
}
