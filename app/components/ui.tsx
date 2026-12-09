import { Eye, EyeOff, Loader2, X } from "lucide-react";
import { forwardRef, useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { Link } from "react-router";
import { BRAND } from "~/lib/brand";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

type Variant = "primary" | "secondary" | "ghost" | "danger" | "brand";
type Size = "sm" | "md" | "lg";

const variants: Record<Variant, string> = {
  primary: "bg-ink text-white hover:bg-ink-2 shadow-[0_1px_0_rgba(255,255,255,.15)_inset,0_6px_16px_-8px_rgba(23,20,15,.6)]",
  brand: "bg-brand-btn text-white hover:bg-brand-ink shadow-[0_6px_16px_-8px_rgba(212,61,10,.75)]",
  secondary: "bg-card text-ink border border-line-2 hover:bg-paper",
  ghost: "text-ink-2 hover:bg-ink/5",
  danger: "bg-card text-bad border border-bad/25 hover:bg-bad-soft",
};
const sizes: Record<Size, string> = {
  sm: "h-8 px-3 text-[13px] gap-1.5 rounded-lg",
  md: "h-10 px-4 text-sm gap-2 rounded-xl",
  lg: "h-12 px-5 text-[15px] gap-2 rounded-xl",
};

export function buttonClass(variant: Variant = "primary", size: Size = "md", extra?: string) {
  return cx(
    "inline-flex items-center justify-center font-semibold whitespace-nowrap transition active:scale-[.98] disabled:opacity-50 disabled:pointer-events-none select-none",
    variants[variant],
    sizes[size],
    extra,
  );
}

export const Button = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; loading?: boolean }
>(function Button({ variant = "primary", size = "md", loading, className, children, disabled, ...rest }, ref) {
  return (
    <button ref={ref} className={buttonClass(variant, size, className)} disabled={disabled || loading} {...rest}>
      {loading && <Loader2 className="size-4 animate-spin" />}
      {children}
    </button>
  );
});

export function LinkButton({ to, variant = "primary", size = "md", className, children, ...rest }: { to: string; variant?: Variant; size?: Size; className?: string; children: ReactNode; target?: string; reloadDocument?: boolean }) {
  return (
    <Link to={to} className={buttonClass(variant, size, className)} {...rest}>
      {children}
    </Link>
  );
}

const fieldBase =
  "w-full min-w-0 max-w-full rounded-xl border border-line-2 bg-card px-3.5 text-[15px] text-ink placeholder:text-muted/75 transition focus:border-ink focus:outline-none focus:ring-4 focus:ring-ink/5 disabled:bg-paper disabled:text-muted";

export const Input = forwardRef<
  HTMLInputElement,
  Omit<InputHTMLAttributes<HTMLInputElement>, "prefix"> & { prefix?: ReactNode; suffix?: ReactNode; icon?: ReactNode }
>(function Input({ className, prefix, suffix, icon, ...rest }, ref) {
  if (prefix || suffix || icon) {
    return (
      <div
        className={cx(
          "flex w-full min-w-0 items-center overflow-hidden rounded-xl border border-line-2 bg-card transition focus-within:border-ink focus-within:ring-4 focus-within:ring-ink/5 has-[:disabled]:bg-paper has-[:disabled]:opacity-75",
          className,
        )}
      >
        {icon && <span className="flex shrink-0 items-center pl-3.5 text-muted select-none">{icon}</span>}
        {prefix && (
          <span className="flex h-11 shrink-0 items-center justify-center border-r border-line bg-paper/65 px-3 text-sm font-medium whitespace-nowrap text-muted select-none">
            {prefix}
          </span>
        )}
        <input
          ref={ref}
          className="h-11 min-w-0 flex-1 bg-transparent px-3 text-[15px] text-ink placeholder:text-muted/75 focus:outline-none"
          {...rest}
        />
        {suffix && (
          <span className="flex h-11 shrink-0 items-center justify-center border-l border-line bg-paper/65 px-3 text-sm font-medium whitespace-nowrap text-muted select-none">
            {suffix}
          </span>
        )}
      </div>
    );
  }
  return <input ref={ref} className={cx(fieldBase, "h-11", className)} {...rest} />;
});

export const PasswordInput = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, "type">>(
  function PasswordInput({ className, ...rest }, ref) {
    const [show, setShow] = useState(false);
    return (
      <div
        className={cx(
          "flex w-full min-w-0 items-center overflow-hidden rounded-xl border border-line-2 bg-card transition focus-within:border-ink focus-within:ring-4 focus-within:ring-ink/5 has-[:disabled]:bg-paper has-[:disabled]:opacity-75",
          className,
        )}
      >
        <input
          ref={ref}
          type={show ? "text" : "password"}
          className="h-11 min-w-0 flex-1 bg-transparent px-3.5 text-[15px] text-ink placeholder:text-muted/75 focus:outline-none"
          {...rest}
        />
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          className="grid h-11 w-11 shrink-0 place-items-center text-muted hover:text-ink"
          aria-label={show ? "Sembunyikan password" : "Tampilkan password"}
        >
          {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
    );
  },
);

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cx(fieldBase, "min-h-24 py-2.5 leading-relaxed", className)} {...rest} />;
});

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cx(fieldBase, "h-11 appearance-none bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2216%22 height=%2216%22 fill=%22none%22 stroke=%22%23736d62%22 stroke-width=%222%22><path d=%22m4 6 4 4 4-4%22/></svg>')] bg-[right_12px_center] bg-no-repeat pr-9", className)} {...rest}>
      {children}
    </select>
  );
}

export function Field({ label, hint, error, children, className }: { label: string; hint?: ReactNode; error?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx("block min-w-0", className)}>
      <span className="mb-1.5 block text-[13px] font-semibold text-ink-2">{label}</span>
      {children}
      {error ? <span className="mt-1.5 block break-words text-[13px] text-bad">{error}</span> : hint ? <span className="mt-1.5 block break-words text-[13px] text-muted">{hint}</span> : null}
    </label>
  );
}

export function Switch({ checked, onChange, name, label, desc }: { checked: boolean; onChange: (v: boolean) => void; name?: string; label: string; desc?: string }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 py-1">
      <span className="min-w-0 flex-1 break-words">
        <span className="block text-sm font-semibold">{label}</span>
        {desc && <span className="mt-0.5 block text-[13px] text-muted">{desc}</span>}
      </span>
      <input type="checkbox" role="switch" aria-checked={checked} name={name} className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} value="on" />
      <span className="relative mt-0.5 h-6 w-10 shrink-0 rounded-full bg-line-2 transition peer-checked:bg-ink peer-focus-visible:ring-2 peer-focus-visible:ring-brand after:absolute after:left-0.5 after:top-0.5 after:size-5 after:rounded-full after:bg-white after:shadow after:transition peer-checked:after:translate-x-4" />
    </label>
  );
}

export function Card({ children, className, ...rest }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx("rounded-2xl border border-line bg-card shadow-[0_1px_2px_rgba(23,20,15,.04)]", className)} {...rest}>
      {children}
    </div>
  );
}

export function CardHeader({ title, desc, action }: { title: ReactNode; desc?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4 sm:gap-4">
      <div className="min-w-0 flex-1">
        <h2 className="break-words text-[15px] font-bold">{title}</h2>
        {desc && <p className="mt-0.5 break-words text-[13px] text-muted">{desc}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

const tones = {
  neutral: "bg-ink/5 text-ink-2",
  ok: "bg-ok-soft text-ok",
  warn: "bg-warn-soft text-warn",
  bad: "bg-bad-soft text-bad",
  brand: "bg-brand-soft text-brand-ink",
  dark: "bg-ink text-white",
};

export function Badge({ tone = "neutral", children, className }: { tone?: keyof typeof tones; children: ReactNode; className?: string }) {
  return <span className={cx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap", tones[tone], className)}>{children}</span>;
}

export function statusTone(s: string): keyof typeof tones {
  return s === "paid" ? "ok" : s === "review" ? "warn" : s === "pending" ? "neutral" : "bad";
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className={cx("m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-hidden rounded-2xl border border-line bg-card p-0 text-ink shadow-2xl backdrop:bg-ink/40 backdrop:backdrop-blur-sm open:flex open:flex-col open:animate-pop", wide ? "max-w-2xl" : "max-w-md")}
    >
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-4">
        <h2 className="min-w-0 flex-1 truncate font-bold">{title}</h2>
        <button type="button" onClick={onClose} className="-mr-2 shrink-0 rounded-lg p-1.5 text-muted hover:bg-ink/5" aria-label="Tutup">
          <X className="size-4" />
        </button>
      </div>
      <div className="overflow-x-hidden overflow-y-auto p-5">{children}</div>
    </dialog>
  );
}

export function EmptyState({ icon, title, desc, action }: { icon: ReactNode; title: string; desc: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <div className="mb-4 grid size-12 place-items-center rounded-2xl bg-brand-soft text-brand">{icon}</div>
      <h3 className="font-bold">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-muted">{desc}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, desc, action }: { title: string; desc?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0 flex-1">
        <h1 className="break-words text-2xl font-bold tracking-tight">{title}</h1>
        {desc && <p className="mt-1 break-words text-sm text-muted">{desc}</p>}
      </div>
      {action}
    </div>
  );
}

export function Alert({ tone = "warn", children, className }: { tone?: "warn" | "bad" | "ok" | "brand"; children: ReactNode; className?: string }) {
  const map = { warn: "bg-warn-soft text-warn border-warn/20", bad: "bg-bad-soft text-bad border-bad/20", ok: "bg-ok-soft text-ok border-ok/20", brand: "bg-brand-soft text-brand-ink border-brand/20" };
  return <div className={cx("min-w-0 break-words rounded-xl border px-4 py-3 text-sm", map[tone], className)}>{children}</div>;
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cx("inline-flex shrink-0 items-center gap-2 whitespace-nowrap font-bold tracking-tight", className)}>
      <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-hidden>
        <rect width="32" height="32" rx="9" fill="#17140f" />
        <path d="M9 12h5v5H9zM18 9h5v5h-5zM18 18h5v5h-5z" fill="#ff5b24" />
        <path d="M9 20h5v3H9z" fill="#fff" />
      </svg>
      <span className="text-[17px]">{BRAND.slug}</span>
    </span>
  );
}
