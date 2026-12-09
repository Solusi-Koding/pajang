import { data, Form, Link, useNavigation } from "react-router";
import { MailCheck } from "lucide-react";
import { AuthShell } from "~/components/AuthShell";
import { Alert, Button, Field, Input } from "~/components/ui";
import { getAuth } from "~/lib/auth.server";
import { appUrl } from "~/lib/host.server";
import type { Route } from "./+types/auth.forgot";
import { BRAND } from "~/lib/brand";

export const meta = () => [{ title: `Lupa password · ${BRAND.name}` }, { name: "robots", content: "noindex, nofollow" }];

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const email = String((await request.formData()).get("email") ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return data({ error: "Email tidak valid" }, { status: 400 });
  try {
    await getAuth(env).api.requestPasswordReset({ body: { email, redirectTo: appUrl(env, "/atur-password") } });
  } catch (e) {
    console.error("[auth] reset request", e);
  }
  // Same answer whether or not the account exists, so emails can't be probed.
  return { sent: email };
}

export default function Forgot({ actionData }: Route.ComponentProps) {
  const busy = useNavigation().state !== "idle";
  const sent = actionData && "sent" in actionData ? actionData.sent : null;
  return (
    <AuthShell
      title="Lupa password"
      subtitle="Masukkan email akunmu, kami kirim link untuk membuat password baru."
      footer={<>Ingat lagi? <Link to="/masuk" className="font-semibold text-ink underline underline-offset-4">Masuk</Link></>}
    >
      {sent ? (
        <div className="text-center">
          <MailCheck className="mx-auto size-10 text-ink/70" />
          <p className="mt-3 text-sm leading-relaxed text-ink/80">
            Kalau <b className="break-all">{sent}</b> terdaftar, link atur ulang password sudah dikirim. Cek juga folder spam.
          </p>
        </div>
      ) : (
        <Form method="post" className="space-y-4">
          {actionData && "error" in actionData && <Alert tone="bad">{actionData.error}</Alert>}
          <Field label="Email">
            <Input name="email" type="email" autoComplete="email" required placeholder="kamu@email.com" />
          </Field>
          <Button size="lg" className="w-full" loading={busy}>Kirim link</Button>
        </Form>
      )}
    </AuthShell>
  );
}
