import { data, Form, Link, redirect, useNavigation, useSearchParams } from "react-router";
import { AuthShell } from "~/components/AuthShell";
import { Alert, Button, Field, PasswordInput } from "~/components/ui";
import { getAuth } from "~/lib/auth.server";
import type { Route } from "./+types/auth.reset";
import { BRAND } from "~/lib/brand";

export const meta = () => [{ title: `Password baru · ${BRAND.name}` }, { name: "robots", content: "noindex, nofollow" }];

export async function action({ request, context }: Route.ActionArgs) {
  const form = await request.formData();
  const token = String(form.get("token") ?? "");
  const password = String(form.get("password") ?? "");
  if (password.length < 8) return data({ error: "Password minimal 8 karakter." }, { status: 400 });
  if (password !== String(form.get("confirm") ?? "")) return data({ error: "Konfirmasi password tidak sama." }, { status: 400 });
  try {
    await getAuth(context.cloudflare.env).api.resetPassword({ body: { newPassword: password, token } });
  } catch {
    return data({ error: "Link sudah kedaluwarsa atau sudah dipakai. Minta link baru ya." }, { status: 400 });
  }
  return redirect("/masuk?reset=1");
}

export default function Reset({ actionData }: Route.ComponentProps) {
  const [params] = useSearchParams();
  const token = params.get("token");
  const busy = useNavigation().state !== "idle";
  const invalid = !token || params.get("error");
  return (
    <AuthShell title="Buat password baru" subtitle="Minimal 8 karakter. Setelah ini, semua perangkat lain akan keluar otomatis." footer={<Link to="/masuk" className="font-semibold text-ink underline underline-offset-4">Kembali ke halaman masuk</Link>}>
      {invalid ? (
        <div className="space-y-4">
          <Alert tone="bad">Link tidak valid atau sudah kedaluwarsa.</Alert>
          <Link to="/lupa-password" className="block text-center text-sm font-semibold underline underline-offset-4">Minta link baru</Link>
        </div>
      ) : (
        <Form method="post" className="space-y-4">
          <input type="hidden" name="token" value={token} />
          {actionData?.error && <Alert tone="bad">{actionData.error}</Alert>}
          <Field label="Password baru">
            <PasswordInput name="password" autoComplete="new-password" required minLength={8} />
          </Field>
          <Field label="Ulangi password">
            <PasswordInput name="confirm" autoComplete="new-password" required minLength={8} />
          </Field>
          <Button size="lg" className="w-full" loading={busy}>Simpan password</Button>
        </Form>
      )}
    </AuthShell>
  );
}
