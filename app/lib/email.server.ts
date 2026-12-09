import { rupiah } from "./format";

type Mail = { to: string; subject: string; heading: string; lines: string[]; cta?: { label: string; url: string }; replyTo?: string };

function escape(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function render(m: Mail, appName: string) {
  const body = m.lines.map((l) => `<p style="margin:0 0 12px;color:#3f3a33;font-size:15px;line-height:1.6">${escape(l)}</p>`).join("");
  const cta = m.cta
    ? `<a href="${escape(m.cta.url)}" style="display:inline-block;margin-top:8px;background:#1f1b16;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:600;font-size:15px">${escape(m.cta.label)}</a>`
    : "";
  return `<!doctype html><html><body style="margin:0;background:#f6f3ee;font-family:-apple-system,Segoe UI,Roboto,sans-serif">
<div style="max-width:520px;margin:0 auto;padding:32px 20px">
<div style="background:#fff;border:1px solid #e7e0d4;border-radius:16px;padding:28px">
<h1 style="margin:0 0 16px;font-size:20px;color:#1f1b16">${escape(m.heading)}</h1>${body}${cta}
</div>
<p style="color:#9a8f80;font-size:12px;text-align:center;margin-top:16px">Dikirim lewat ${escape(appName)}</p>
</div></body></html>`;
}

export async function sendMail(env: Env, m: Mail) {
  if (/@example\.com$/i.test(m.to)) return;
  const html = render(m, env.APP_NAME);
  if (!env.RESEND_API_KEY) {
    console.log(`[mail:dev] to=${m.to} subject="${m.subject}" cta=${m.cta?.url ?? "-"}`);
    return;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [m.to], subject: m.subject, html, reply_to: m.replyTo }),
  });
  if (!res.ok) console.error("[mail] resend failed", res.status, await res.text());
}

export function orderLines(o: { code: string; productTitle: string; total: number }) {
  return [`Order ${o.code}: ${o.productTitle}`, `Total: ${rupiah(o.total)}`];
}
