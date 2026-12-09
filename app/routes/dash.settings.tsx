import { eq } from "drizzle-orm";
import { useEffect, useState } from "react";
import { Form, Link, useFetcher } from "react-router";
import { BarChart3, Bot, Check, ChevronRight, Copy, LogOut, MessageSquareQuote, QrCode, ScanLine, TicketPercent, Trash2 } from "lucide-react";
import { Alert, Badge, Button, Card, CardHeader, Field, Input, PageHeader, Select, Switch } from "~/components/ui";
import { createToken, listTokens, revokeToken } from "~/lib/api-tokens.server";
import { requireStore } from "~/lib/auth.server";
import { formatDateTime, timeAgo } from "~/lib/format";
import { appUrl } from "~/lib/host.server";
import { getDb } from "~/lib/db.server";
import { stores } from "~/lib/schema";
import type { Route } from "./+types/dash.settings";
import { BRAND } from "~/lib/brand";

export const meta = () => [{ title: `Pengaturan · ${BRAND.name}` }];

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { user, store } = await requireStore(request, env);
  const tokens = await listTokens(getDb(env), store.id);
  return {
    email: user.email,
    mcpUrl: appUrl(env, "/mcp"),
    tokens: tokens.map((t) => ({ ...t, lastUsedAt: t.lastUsedAt?.getTime() ?? null, createdAt: t.createdAt.getTime() })),
    notifyEmail: store.notifyEmail,
    hasQris: Boolean(store.qrisPayload),
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const { store } = await requireStore(request, env);
  const form = await request.formData();
  if (form.get("intent") === "token-create") {
    try {
      const token = await createToken(getDb(env), store.id, String(form.get("name") ?? ""), form.get("scope") === "read" ? "read" : "write");
      return { newToken: token };
    } catch (e) {
      return { tokenError: (e as Error).message };
    }
  }
  if (form.get("intent") === "token-revoke") {
    await revokeToken(getDb(env), store.id, String(form.get("id") ?? ""));
    return { tokenRevoked: true };
  }
  await getDb(env).update(stores).set({ notifyEmail: form.get("notifyEmail") === "on" }).where(eq(stores.id, store.id));
  return { ok: true };
}

export default function Settings({ loaderData }: Route.ComponentProps) {
  const [notifyEmail, setNotifyEmail] = useState(loaderData.notifyEmail);
  const fetcher = useFetcher<{ ok?: boolean }>();

  useEffect(() => {
    setNotifyEmail(loaderData.notifyEmail);
  }, [loaderData.notifyEmail]);

  return (
    <div className="animate-rise space-y-6">
      <PageHeader title="Pengaturan" desc={`Masuk sebagai ${loaderData.email}`} />

      <Card>
        <CardHeader
          title="Notifikasi order"
          desc="Kabari aku saat pembeli menandai sudah bayar"
          action={fetcher.state === "idle" && fetcher.data?.ok ? <span className="text-xs font-semibold text-ok">Tersimpan</span> : null}
        />
        <div className="p-5">
          <fetcher.Form method="post" onChange={(e) => fetcher.submit(e.currentTarget)}>
            <Switch name="notifyEmail" checked={notifyEmail} onChange={setNotifyEmail} label="Email" desc={`Dikirim ke ${loaderData.email}`} />
          </fetcher.Form>
        </div>
      </Card>

      <AiAccessCard mcpUrl={loaderData.mcpUrl} tokens={loaderData.tokens} />

      <Card className="divide-y divide-line lg:hidden">
        {[
          { to: "/dasbor/statistik", label: "Statistik", icon: BarChart3 },
          { to: "/dasbor/promo", label: "Kode promo", icon: TicketPercent },
          { to: "/dasbor/ulasan", label: "Ulasan pembeli", icon: MessageSquareQuote },
          { to: "/dasbor/checkin", label: "Check-in event", icon: ScanLine },
        ].map((l) => (
          <Link key={l.to} to={l.to} className="flex items-center gap-3 px-5 py-4 text-sm font-semibold">
            <l.icon className="size-5 text-muted" />
            <span className="flex-1">{l.label}</span>
            <ChevronRight className="size-4 text-muted" />
          </Link>
        ))}
        <Link to="/dasbor/pembayaran" className="flex items-center gap-3 px-5 py-4 text-sm font-semibold">
          <QrCode className="size-5 text-muted" />
          <span className="flex-1">Pembayaran QRIS</span>
          {!loaderData.hasQris && <Badge tone="brand">Belum dipasang</Badge>}
          <ChevronRight className="size-4 text-muted" />
        </Link>
      </Card>

      <Form method="post" action="/keluar">
        <Button variant="danger"><LogOut className="size-4" /> Keluar</Button>
      </Form>
    </div>
  );
}

type TokenRow = { id: string; name: string; hint: string; scope: "read" | "write"; lastUsedAt: number | null; createdAt: number };

function CopyButton({ text, label = "Salin" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="secondary"
      className="shrink-0"
      onClick={() => {
        navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check className="size-4" /> : <Copy className="size-4" />} {done ? "Tersalin" : label}
    </Button>
  );
}

function Snippet({ title, desc, code }: { title: string; desc?: string; code: string }) {
  return (
    <div className="min-w-0">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold">{title}</p>
          {desc && <p className="text-[13px] text-muted">{desc}</p>}
        </div>
        <CopyButton text={code} />
      </div>
      <pre className="overflow-x-auto rounded-xl bg-ink px-3.5 py-3 text-[12px] leading-relaxed text-white/90"><code>{code}</code></pre>
    </div>
  );
}

function AiAccessCard({ mcpUrl, tokens }: { mcpUrl: string; tokens: TokenRow[] }) {
  const fetcher = useFetcher<{ newToken?: string; tokenError?: string; tokenRevoked?: boolean }>();
  const newToken = fetcher.data?.newToken;
  const shown = newToken ?? "TOKEN_KAMU";
  const name = BRAND.slug;
  return (
    <Card>
      <CardHeader
        title={<span className="inline-flex items-center gap-2"><Bot className="size-5 text-brand" /> Integrasi AI (MCP)</span>}
        desc="Hubungkan tokomu ke Claude, ChatGPT, Cursor, atau asisten AI lain. AI bisa membaca order dan statistik, membuat produk, kode promo, membalas ulasan, dan lainnya."
      />
      <div className="space-y-5 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-xl border border-line bg-paper px-3 py-2 text-[13px]">{mcpUrl}</code>
          <CopyButton text={mcpUrl} label="Salin URL" />
        </div>

        {newToken ? (
          <div className="space-y-4 rounded-2xl border border-brand/30 bg-brand-soft/40 p-4">
            <Alert tone="brand">Salin token ini sekarang. Demi keamanan, token hanya ditampilkan sekali.</Alert>
            <div className="flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 break-all rounded-xl border border-line bg-card px-3 py-2 text-[13px]">{newToken}</code>
              <CopyButton text={newToken} label="Salin token" />
            </div>
          </div>
        ) : (
          <fetcher.Form method="post" className="grid gap-3 sm:grid-cols-[1fr_180px_auto] sm:items-end">
            <input type="hidden" name="intent" value="token-create" />
            <Field label="Nama token">
              <Input name="name" maxLength={60} placeholder="mis. Claude di laptop" />
            </Field>
            <Field label="Akses">
              <Select name="scope" defaultValue="write">
                <option value="write">Baca & ubah</option>
                <option value="read">Baca saja</option>
              </Select>
            </Field>
            <Button loading={fetcher.state !== "idle" && fetcher.formData?.get("intent") === "token-create"}>Buat token</Button>
          </fetcher.Form>
        )}
        {fetcher.data?.tokenError && <Alert tone="bad">{fetcher.data.tokenError}</Alert>}

        {tokens.length > 0 && (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {tokens.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                    <span className="truncate">{t.name}</span>
                    <Badge tone={t.scope === "write" ? "brand" : "neutral"}>{t.scope === "write" ? "Baca & ubah" : "Baca saja"}</Badge>
                  </p>
                  <p className="mt-0.5 break-words text-xs text-muted">
                    <code>{t.hint}</code> · dibuat {formatDateTime(t.createdAt)} · {t.lastUsedAt ? `terakhir dipakai ${timeAgo(t.lastUsedAt)}` : "belum pernah dipakai"}
                  </p>
                </div>
                <fetcher.Form method="post" onSubmit={(e) => { if (!confirm(`Cabut token "${t.name}"? AI yang memakainya langsung kehilangan akses.`)) e.preventDefault(); }}>
                  <input type="hidden" name="intent" value="token-revoke" />
                  <input type="hidden" name="id" value={t.id} />
                  <Button size="sm" variant="secondary"><Trash2 className="size-4" /> Cabut</Button>
                </fetcher.Form>
              </li>
            ))}
          </ul>
        )}

        <details className="group rounded-xl border border-line" open={Boolean(newToken)}>
          <summary className="cursor-pointer select-none px-4 py-3 text-sm font-semibold">Cara memasang di aplikasi AI</summary>
          <div className="space-y-5 border-t border-line p-4">
            <Snippet title="Claude Code" code={`claude mcp add --transport http ${name} ${mcpUrl} --header "Authorization: Bearer ${shown}"`} />
            <Snippet
              title="Cursor, VS Code, Windsurf, Claude Desktop (file konfigurasi)"
              desc="Tambahkan ke mcpServers di file konfigurasi MCP aplikasinya."
              code={JSON.stringify({ mcpServers: { [name]: { type: "http", url: mcpUrl, headers: { Authorization: `Bearer ${shown}` } } } }, null, 2)}
            />
            <Snippet
              title="claude.ai, ChatGPT, dan aplikasi yang hanya meminta URL"
              desc="Tambahkan sebagai custom connector tanpa autentikasi. URL ini berisi token, jadi perlakukan seperti password."
              code={`${mcpUrl}/${shown}`}
            />
          </div>
        </details>
      </div>
    </Card>
  );
}
