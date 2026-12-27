/** Publicly hosted processes, including self-hosted ECS, must never use desktop storage or CLI. */
export function isHostedDeployment(): boolean {
  if (process.env.LEXITRACE_HOSTED === "1" || process.env.VERCEL || process.env.CLOUDFLARE_DEPLOY) return true;
  return typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
}

/** Use an explicitly configured public origin behind Nginx, never an arbitrary forwarded header. */
export function siteOrigin(request: Request): string {
  const origin = process.env.LEXITRACE_SITE_ORIGIN?.trim();
  if (!origin) return new URL(request.url).origin;
  const url = new URL(origin);
  if (url.protocol !== "https:" || url.username || url.password || url.origin !== origin) {
    throw new Error("LEXITRACE_SITE_ORIGIN 需要 HTTPS 站点地址，不含路径或末尾斜杠");
  }
  return url.origin;
}
