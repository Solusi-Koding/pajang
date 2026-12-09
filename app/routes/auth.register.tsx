import { data, Form, Link, redirect, useNavigation } from "react-router";
import { AuthShell, GoogleButton, OrDivider } from "~/components/AuthShell";
import { Alert, Button, Field, Input, PasswordInput } from "~/components/ui";
import { getAuth, getUser, hasOwner } from "~/lib/auth.server";
import type { Route } from "./+types/auth.register";
import { BRAND } from "~/lib/brand";

export const meta = () => [{ title: `Buat akun pemilik · ${BRAND.name}` }, { name: "robots", content: "noindex, nofollow" }];

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  if (await getUser(request, env)) throw redirect("/mulai");
  if (await hasOwner(env)) throw redirect("/masuk");
  return { google: Boolean(env.GOOGLE_CLIENT_ID) };
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  if (await hasOwner(env)) return redirect("/masuk");
  const form = await request.formData();
  const name = String(form.get("name") ?? "").trim();
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  if (password.length < 8) return data({ error: "Password minimal 8 karakter." }, { status: 400 });
  const res = await getAuth(env).api.signUpEmail({ body: { name, email, password }, asResponse: true });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { code?: string } | null;
    const msg = body?.code?.includes("EXISTS") ? "Email ini sudah terdaftar. Silakan masuk." : "Pendaftaran gagal. Cek lagi datanya.";
    return data({ error: msg }, { status: 400 });
  }
  const headers = new Headers();
  for (const c of res.headers.getSetCookie()) headers.append("set-cookie", c);
  return redirect("/mulai", { headers });
}

export default function Register({ loaderData, actionData }: Route.ComponentProps) {
  const busy = useNavigation().state !== "idle";
  return (
    <AuthShell
      title="Buat akun pemilik toko"
      subtitle="Akun pertama yang dibuat menjadi pemilik toko ini. Setelah itu pendaftaran ditutup."
      footer={<>Sudah punya akun? <Link to="/masuk" className="font-semibold text-ink underline underline-offset-4">Masuk</Link></>}
    >
      {loaderData.google && (
        <>
          <GoogleButton next="/mulai" />
          <OrDivider />
        </>
      )}
      <Form method="post" className="space-y-4">
        {actionData?.error && <Alert tone="bad">{actionData.error}</Alert>}
        <Field label="Nama">
          <Input name="name" autoComplete="name" required placeholder="Nama kamu" />
        </Field>
        <Field label="Email">
          <Input name="email" type="email" autoComplete="email" required placeholder="kamu@email.com" />
        </Field>
        <Field label="Password" hint="Minimal 8 karakter">
          <PasswordInput name="password" autoComplete="new-password" required minLength={8} />
        </Field>
        <Button size="lg" className="w-full" loading={busy}>Buat akun</Button>
      </Form>
    </AuthShell>
  );
}
