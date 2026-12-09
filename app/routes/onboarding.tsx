import { nanoid } from "nanoid";
import { useState } from "react";
import { data, Form, redirect, useNavigation } from "react-router";
import { Alert, Button, Field, Input, Logo } from "~/components/ui";
import { requireUser } from "~/lib/auth.server";
import { getDb } from "~/lib/db.server";
import { stores } from "~/lib/schema";
import type { Route } from "./+types/onboarding";
import { BRAND } from "~/lib/brand";

export const meta = () => [{ title: `Siapkan toko · ${BRAND.name}` }, { name: "robots", content: "noindex, nofollow" }];

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const u = await requireUser(request, env);
  if (await getDb(env).query.stores.findFirst({ columns: { id: true } })) throw redirect("/dasbor");
  return { name: u.name };
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const u = await requireUser(request, env);
  const form = await request.formData();
  const name = String(form.get("name") ?? "").trim().slice(0, 60);
  if (!name) return data({ error: "Nama toko wajib diisi" }, { status: 400 });
  const db = getDb(env);
  if (await db.query.stores.findFirst({ columns: { id: true } })) return redirect("/dasbor");
  await db.insert(stores).values({
    id: nanoid(12),
    userId: u.id,
    username: "toko",
    name,
    bio: "",
    theme: { preset: "kertas" },
    setupStep: 0,
    blocks: [],
    socials: {},
  });
  return redirect("/siapkan");
}

export default function Onboarding({ loaderData, actionData }: Route.ComponentProps) {
  const [name, setName] = useState(loaderData.name);
  const busy = useNavigation().state !== "idle";

  return (
    <div className="min-h-dvh px-6 py-8">
      <Logo />
      <div className="mx-auto mt-10 max-w-lg animate-rise">
        <p className="text-sm font-semibold text-brand">Langkah 1 dari 6</p>
        <h1 className="mt-2 font-display text-4xl font-semibold tracking-tight">Beri nama tokomu</h1>
        <p className="mt-2 text-muted">Nama ini tampil di halaman toko. Langkah berikutnya: profil, gaya, produk pertama, dan QRIS.</p>

        <Form method="post" className="mt-8 space-y-6">
          {actionData?.error && <Alert tone="bad">{actionData.error}</Alert>}
          <Field label="Nama toko">
            <Input name="name" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="mis. Nadia Ilustrasi" />
          </Field>
          <Button size="lg" className="w-full" loading={busy} disabled={!name.trim()}>
            Lanjut
          </Button>
        </Form>
      </div>
    </div>
  );
}
