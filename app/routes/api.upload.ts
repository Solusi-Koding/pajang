import { data } from "react-router";
import { requireStore } from "~/lib/auth.server";
import { putUpload } from "~/lib/storage.server";
import type { Route } from "./+types/api.upload";

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  await requireStore(request, env);
  const form = await request.formData();
  const file = form.get("file") as File;
  const kind = form.get("kind");
  try {
    const res =
      kind === "file"
        ? await putUpload(env, file, "files", { maxMb: 95 })
        : await putUpload(env, file, "pub", { maxMb: 8, imagesOnly: true });
    return res;
  } catch (e) {
    return data({ error: (e as Error).message }, { status: 400 });
  }
}
