"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiPost } from "@/lib/api";

export function ResetPasswordForm({
    defaultUsername = "",
    backHref,
    backLabel,
    isLoggedIn,
}: {
    defaultUsername?: string;
    backHref: string;
    backLabel: string;
    isLoggedIn: boolean;
}) {
    const router = useRouter();

    const [username, setUsername] = useState(defaultUsername);
    const [newPassword, setNewPassword] = useState("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState(false);

    return (
        <form
            className="mt-6 grid gap-3"
            onSubmit={async (e) => {
                e.preventDefault();
                setError(null);
                setSuccess(false);
                setLoading(true);
                try {
                    await apiPost("/api/auth/reset-password", {
                        username,
                        newPassword,
                    });
                    if (isLoggedIn) {
                        setSuccess(true);
                        setNewPassword("");
                    } else {
                        router.push("/login");
                    }
                } catch (err) {
                    setError(
                        err instanceof Error
                            ? err.message
                            : "Reset failed",
                    );
                } finally {
                    setLoading(false);
                }
            }}
        >
            <label className="grid gap-1">
                <div className="text-sm font-medium">Username (Mobile No.)</div>
                <input
                    className="rounded border px-3 py-2 ui-field"
                    style={{ borderColor: "var(--border)", background: "var(--card)" }}
                    inputMode="numeric"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. 9876543210"
                    required
                />
            </label>

            <label className="grid gap-1">
                <div className="text-sm font-medium">New Password</div>
                <input
                    className="rounded border px-3 py-2 ui-field"
                    style={{ borderColor: "var(--border)", background: "var(--card)" }}
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Set a new password"
                    required
                />
            </label>

            <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                    className="inline-flex items-center justify-center h-10 rounded-full border px-4 text-sm font-semibold whitespace-nowrap ui-click"
                    style={{
                        borderColor: "rgba(59, 130, 246, 0.5)",
                        background: "linear-gradient(135deg, rgba(37,99,235,0.95), rgba(14,165,233,0.9))",
                        color: "#e0f2fe",
                    }}
                    disabled={loading}
                    type="submit"
                >
                    {loading ? "Saving…" : "Reset Password"}
                </button>
                <Link
                    href={backHref}
                    className="inline-flex items-center justify-center h-10 rounded-full border px-4 text-sm whitespace-nowrap ui-click"
                    style={{ borderColor: "var(--border)", background: "var(--muted)" }}
                >
                    {backLabel}
                </Link>
            </div>

            {error ? <div className="text-sm text-tone-danger">{error}</div> : null}
            {success ? (
                <div className="rounded-xl border p-3 text-sm" role="status" style={{ borderColor: "rgba(16,185,129,0.45)", background: "rgba(16,185,129,0.1)" }}>
                    Password updated successfully.{" "}
                    <Link href={backHref} className="underline font-medium">
                        Return to {backLabel.replace(/^←\s*/, "")}
                    </Link>
                </div>
            ) : null}
        </form>
    );
}
