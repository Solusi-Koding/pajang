export function appUrl(env: Env, path = "") {
  return env.APP_URL.replace(/\/$/, "") + path;
}
