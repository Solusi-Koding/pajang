import { redirect } from "react-router";
import { getAuth } from "~/lib/auth.server";
import type { Route } from "./+types/auth.logout";

export async function action({ request, context }: Route.ActionArgs) {
  const next = (await request.clone().formData().catch(() => null))?.get("next");
  const res = await getAuth(context.cloudflare.env).api.signOut({ headers: request.headers, asResponse: true });
  const headers = new Headers();
  for (const c of res.headers.getSetCookie()) headers.append("set-cookie", c);
  return redirect(next === "/daftar" ? "/daftar" : "/masuk", { headers });
}

export function loader() {
  return redirect("/dasbor");
}
