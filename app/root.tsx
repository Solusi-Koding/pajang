import { isRouteErrorResponse, Links, Meta, Outlet, Scripts, ScrollRestoration } from "react-router";
import type { Route } from "./+types/root";
import { BRAND } from "./lib/brand";
import "./app.css";

export const links: Route.LinksFunction = () => [
  { rel: "preconnect", href: "https://fonts.googleapis.com" },
  { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
  {
    rel: "stylesheet",
    href: "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Fraunces:opsz,wght@9..144,500;9..144,600;9..144,700&display=swap",
  },
  { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
  { rel: "icon", href: "/icon-192.png", sizes: "192x192", type: "image/png" },
  { rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180" },
  { rel: "manifest", href: "/manifest.webmanifest" },
];

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#f7f5f0" />
        <Meta />
        <Links />
        <noscript><style>{`.p-loader{display:none!important}`}</style></noscript>
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let title = "Ada yang tidak beres";
  let details = "Coba muat ulang halaman ini sebentar lagi.";
  let stack: string | undefined;
  if (isRouteErrorResponse(error)) {
    if (error.status === 404) {
      title = "Halaman tidak ditemukan";
      details = typeof error.data === "string" && error.data ? error.data : "Link-nya mungkin salah ketik atau sudah tidak aktif.";
    } else details = error.statusText || details;
  } else if (import.meta.env.DEV && error instanceof Error) {
    details = error.message;
    stack = error.stack;
  }
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <title>{`${title} · ${BRAND.name}`}</title>
      <meta name="robots" content="noindex, nofollow" />
      <div className="max-w-md text-center">
        <p className="font-display text-6xl text-brand">{isRouteErrorResponse(error) ? error.status : "!"}</p>
        <h1 className="mt-4 text-xl font-bold">{title}</h1>
        <p className="mt-2 text-muted">{details}</p>
        {stack && <pre className="mt-6 max-h-80 overflow-auto rounded-xl bg-ink p-4 text-left text-xs text-white">{stack}</pre>}
      </div>
    </main>
  );
}
