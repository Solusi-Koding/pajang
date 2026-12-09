import type { ReactNode } from "react";
import { Link } from "react-router";
import { authClient } from "~/lib/auth-client";
import { Logo } from "./ui";

export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle: string; children: ReactNode; footer: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1.05fr]">
      <div className="flex min-w-0 flex-col px-5 py-8 sm:px-12">
        <Link to="/" className="self-start">
          <Logo />
        </Link>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10 animate-rise">
          <h1 className="font-display text-[34px] leading-tight font-semibold tracking-tight">{title}</h1>
          <p className="mt-2 text-muted">{subtitle}</p>
          <div className="mt-8">{children}</div>
          <div className="mt-8 text-center text-sm text-muted">{footer}</div>
        </div>
      </div>
      <div className="relative hidden min-w-0 overflow-hidden bg-ink lg:block">
        <div className="absolute inset-0 bg-[radial-gradient(60%_50%_at_70%_20%,rgba(255,91,36,.35),transparent),radial-gradient(50%_40%_at_20%_90%,rgba(139,147,255,.25),transparent)]" />
        <div className="relative flex h-full flex-col justify-between p-12 text-white">
          <p className="max-w-md font-display text-[40px] leading-[1.1]">
            Jualan apa saja. Uangnya langsung masuk ke <span className="text-brand">QRIS-mu sendiri.</span>
          </p>
          <MiniStore />
          <div className="grid grid-cols-3 gap-6 text-sm text-white/70">
            <div><b className="block text-2xl text-white">0%</b>potongan transaksi</div>
            <div><b className="block text-2xl text-white">1 tap</b>konfirmasi bayar</div>
            <div><b className="block text-2xl text-white">3</b>tema siap pakai</div>
          </div>
        </div>
      </div>
    </div>
  );
}

function MiniStore() {
  return (
    <div className="mx-auto w-[280px] rotate-[-4deg] rounded-[36px] border border-white/15 bg-[#f6f3ee] p-3 shadow-2xl">
      <div className="rounded-[28px] bg-[#f6f3ee] px-4 pt-6 pb-4 text-[#1f1b16]">
        <div className="mx-auto size-14 rounded-full bg-gradient-to-br from-orange-300 to-rose-400" />
        <p className="mt-3 text-center font-display text-lg font-semibold">Nadia Ilustrasi</p>
        <p className="text-center text-xs text-[#776d60]">Brush & template Procreate</p>
        {["Brush Pack Vol. 3", "Kelas Procreate Pemula", "Traktir kopi"].map((t, i) => (
          <div key={t} className="mt-3 flex items-center gap-3 rounded-2xl border border-[#e7e0d4] bg-white p-2.5">
            <div className={`size-10 rounded-xl ${["bg-amber-200", "bg-violet-200", "bg-rose-200"][i]}`} />
            <div className="flex-1">
              <p className="text-[13px] font-semibold">{t}</p>
              <p className="text-[11px] text-[#776d60]">{["Rp45.000", "Rp149.000", "Bebas"][i]}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function GoogleButton({ next }: { next: string }) {
  return (
    <button
      type="button"
      onClick={() => authClient.signIn.social({ provider: "google", callbackURL: next })}
      className="flex h-12 w-full items-center justify-center gap-3 rounded-xl border border-line-2 bg-card text-[15px] font-semibold transition hover:bg-paper active:scale-[.99]"
    >
      <svg viewBox="0 0 48 48" className="size-5" aria-hidden>
        <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
        <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
        <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2c-2 1.5-4.5 2.4-7.2 2.4-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
        <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
      </svg>
      Lanjut dengan Google
    </button>
  );
}

export function OrDivider() {
  return (
    <div className="my-6 flex items-center gap-3 text-xs font-medium text-muted">
      <span className="h-px flex-1 bg-line-2" />
      atau pakai email
      <span className="h-px flex-1 bg-line-2" />
    </div>
  );
}
