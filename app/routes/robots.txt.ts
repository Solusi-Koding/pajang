import { appUrl } from "~/lib/host.server";
import type { Route } from "./+types/robots.txt";

export async function loader({ context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const lines = [
    "User-agent: *",
    "Allow: /",
    "Disallow: /o/",
    "Disallow: /go/",
    "Disallow: /api/",
    "Disallow: /mcp",
    "Disallow: /dasbor",
    "Disallow: /mulai",
    "Disallow: /siapkan",
    "Disallow: /keluar",
    "Disallow: /lupa-password",
    "Disallow: /atur-password",
    "",
    `Sitemap: ${appUrl(env, "/sitemap.xml")}`,
  ];
  return new Response(lines.join("\n") + "\n", {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
