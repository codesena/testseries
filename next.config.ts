import type { NextConfig } from "next";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  // Enable Next.js version-skew protection so open tabs/PWAs hard-reload cleanly after a new deploy.
  deploymentId: process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_GIT_COMMIT_SHA || undefined,
  // Keep dependency resolution scoped to this app even when a parent lockfile exists.
  turbopack: {
    root: projectRoot,
  },
  // Permit another device on the local network to load the dev HMR endpoint.
  allowedDevOrigins: ["192.168.0.4", "192.168.0.5"],
};

export default nextConfig;
