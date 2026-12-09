import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { count, eq } from "drizzle-orm";
import { redirect } from "react-router";
import { getDb } from "./db.server";
import { sendMail } from "./email.server";
import { account, session, stores, user, verification } from "./schema";
import { BRAND } from "./brand";

export function getAuth(env: Env) {
  return betterAuth({
    appName: env.APP_NAME,
    baseURL: env.APP_URL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.APP_URL],
    database: drizzleAdapter(getDb(env), {
      provider: "sqlite",
      schema: { user, session, account, verification },
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      autoSignIn: true,
      resetPasswordTokenExpiresIn: 3600,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await sendMail(env, {
          to: user.email,
          subject: `Atur ulang password ${BRAND.name}`,
          heading: "Atur ulang password",
          lines: [`Halo ${user.name}, ada permintaan untuk mengganti password akunmu.`, "Link ini berlaku 1 jam. Abaikan email ini kalau kamu tidak memintanya."],
          cta: { label: "Buat password baru", url },
        });
      },
    },
    socialProviders: env.GOOGLE_CLIENT_ID
      ? { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET, prompt: "select_account" } }
      : undefined,
    session: { cookieCache: { enabled: true, maxAge: 5 * 60 } },
    databaseHooks: {
      user: {
        create: {
          before: async () => {
            if (await hasOwner(env)) throw new APIError("FORBIDDEN", { message: "Toko ini sudah punya pemilik. Silakan masuk." });
          },
        },
      },
    },
  });
}

export async function getUser(request: Request, env: Env) {
  const res = await getAuth(env).api.getSession({ headers: request.headers });
  return res?.user ?? null;
}

export async function requireUser(request: Request, env: Env) {
  const u = await getUser(request, env);
  if (!u) {
    const url = new URL(request.url);
    throw redirect(`/masuk?next=${encodeURIComponent(url.pathname + url.search)}`);
  }
  return u;
}

export async function requireStore(request: Request, env: Env) {
  const u = await requireUser(request, env);
  const store = await getDb(env).query.stores.findFirst({ where: eq(stores.userId, u.id) });
  if (!store) throw redirect("/mulai");
  return { user: u, store };
}

// One install serves one store, so only the first account can be created.
export async function hasOwner(env: Env) {
  const [{ n }] = await getDb(env).select({ n: count() }).from(user);
  return n > 0;
}
