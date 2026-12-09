import { data, Form, Link, redirect, useNavigation, useSearchParams } from "react-router";
import { AuthShell, GoogleButton, OrDivider } from "~/components/AuthShell";
import { Alert, Button, Field, Input, PasswordInput } from "~/components/ui";
import { getAuth, getUser, hasOwner } from "~/lib/auth.server";
import type { Route } from "./+types/auth.login";
import { BRAND } from "~/lib/brand";

export const meta = () => [{ title: `Masuk · ${BRAND.name}` }, { name: "robots", content: "noindex, nofollow" }];

function safeNext(n: string | null) {
  return n && n.startsWith("/") && !n.startsWith("//") ? n : "/dasbor";
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  if (await getUser(request, env)) throw redirect(safeNext(new URL(request.url).searchParams.get("next")));
  return { google: Boolean(env.GOOGLE_CLIENT_ID), open: !(await hasOwner(env)) };
}

export async function action({ request, context }: Route.ActionArgs) {
  const form = await request.formData();
  const next = safeNext(String(form.get("next") ?? ""));
  try {
    const res = await getAuth(context.cloudflare.env).api.signInEmail({
      body: { email: String(form.get("email")), password: String(form.get("password")), rememberMe: true },
      asResponse: true,
    });
    if (!res.ok) return data({ error: "Email atau password salah." }, { status: 400 });
    const headers = new Headers();
    for (const c of res.headers.getSetCookie()) headers.append("set-cookie", c);
    return redirect(next, { headers });
  } catch {
    return data({ error: "Email atau password salah." }, { status: 400 });
  }
}

export default function Login({ loaderData, actionData }: Route.ComponentProps) {
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const busy = useNavigation().state !== "idle";
  return (
    <AuthShell
      title="Selamat datang lagi"
      subtitle="Masuk untuk mengelola toko dan pesananmu."
      footer={loaderData.open ? <>Belum ada pemilik toko? <Link to="/daftar" className="font-semibold text-ink underline underline-offset-4">Buat akun</Link></> : undefined}
    >
      {loaderData.google && (
        <>
          <GoogleButton next={next} />
          <OrDivider />
        </>
      )}
      <Form method="post" className="space-y-4">
        <input type="hidden" name="next" value={next} />
        {actionData?.error && <Alert tone="bad">{actionData.error}</Alert>}
        {params.get("reset") && !actionData && <Alert tone="ok">Password sudah diganti. Silakan masuk dengan password baru.</Alert>}
        <Field label="Email">
          <Input name="email" type="email" autoComplete="email" required placeholder="kamu@email.com" />
        </Field>
        <Field label="Password">
          <PasswordInput name="password" autoComplete="current-password" required minLength={8} />
        </Field>
        <div className="-mt-2 text-right">
          <Link to="/lupa-password" className="text-sm font-medium text-ink/70 underline-offset-4 hover:underline">Lupa password?</Link>
        </div>
        <Button size="lg" className="w-full" loading={busy}>Masuk</Button>
      </Form>
    </AuthShell>
  );
}
