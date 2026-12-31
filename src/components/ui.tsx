"use client";
import clsx from "clsx";
import { ChevronDown, CircleAlert, Info, Loader2, TriangleAlert, X } from "lucide-react";
import Link from "next/link";
import {
  useEffect, useId, useLayoutEffect, useRef, useState,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes,
} from "react";
import { usdc } from "@/lib/money";

// --- layout ------------------------------------------------------------------

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="mb-5 flex min-h-[42px] flex-wrap items-center justify-between gap-x-6 gap-y-3 sm:mb-7">
      <title>{`${title} · FinanceOS`}</title>
      <h1 className="text-2xl tracking-tight">{title}</h1>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

export function Panel({ title, action, className, children }: { title?: ReactNode; action?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={clsx("rounded-panel bg-panel p-5 sm:p-6", className)}>
      {(title || action) && (
        <div className="mb-3 flex min-h-[32px] items-center justify-between gap-3">
          {title && <h2 className="text-lg">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export const TextLink = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link href={href} className="shrink-0 rounded text-sm font-medium text-accent hover:underline">{children}</Link>
);

// --- buttons -----------------------------------------------------------------

const VARIANTS = {
  primary: "bg-accent-fill text-white hover:bg-accent-hover",
  secondary: "bg-sunken text-ink hover:bg-line",
  ghost: "text-ink-2 hover:bg-sunken hover:text-ink",
  danger: "bg-bad-soft text-bad hover:brightness-95 dark:hover:brightness-125",
};
const buttonClass = (variant: keyof typeof VARIANTS, size: "sm" | "md") => clsx(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-control font-medium transition-colors disabled:opacity-55",
  size === "md" ? "h-[42px] px-4" : "h-9 px-3 text-sm", VARIANTS[variant]);

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof VARIANTS; size?: "sm" | "md"; busy?: boolean };

export function Button({ variant = "secondary", size = "md", busy, className, children, disabled, ...rest }: ButtonProps) {
  return (
    <button type="button" disabled={disabled || busy} aria-busy={busy || undefined} className={clsx(buttonClass(variant, size), className)} {...rest}>
      {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}{children}
    </button>
  );
}

export const LinkButton = ({ href, variant = "secondary", size = "md", className, children }: { href: string; variant?: keyof typeof VARIANTS; size?: "sm" | "md"; className?: string; children: ReactNode }) => (
  <Link href={href} className={clsx(buttonClass(variant, size), className)}>{children}</Link>
);

export function IconButton({ label, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label}
      className={clsx("inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-control text-ink-2 transition-colors hover:bg-sunken hover:text-ink disabled:pointer-events-none disabled:opacity-35", className)} {...rest}>
      {children}
    </button>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label, tone = "panel" }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string; tone?: "panel" | "hero";
}) {
  const hero = tone === "hero";
  return (
    <div role="radiogroup" aria-label={label} className={clsx("inline-flex max-w-full gap-0.5 overflow-x-auto rounded-control p-1", hero ? "bg-white/15" : "bg-sunken")}
      onKeyDown={(e) => {
        const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        const i = (options.findIndex((o) => o.value === value) + step + options.length) % options.length;
        onChange(options[i].value);
        (e.currentTarget.children[i] as HTMLElement).focus();
      }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} onClick={() => onChange(o.value)}
            className={clsx("whitespace-nowrap rounded-lg px-3 py-1 text-sm font-medium transition-colors focus-visible:!outline-offset-0",
              hero ? (on ? "bg-white text-[#1b49c4]" : "text-white hover:bg-white/15") : on ? "bg-panel text-ink shadow-sm dark:bg-line" : "text-ink-2 hover:text-ink")}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

// --- form controls -----------------------------------------------------------

export function Field({ label, hint, className, children }: { label: string; hint?: ReactNode; className?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label>
      {children(id)}
      {hint && <p className="mt-1.5 text-xs text-ink-2">{hint}</p>}
    </div>
  );
}

export const Input = ({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) => <input className={clsx("field", className)} autoComplete="off" {...rest} />;
export const Textarea = ({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea className={clsx("field", className)} {...rest} />;
export const Select = ({ className, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) => <select className={clsx("field", className)} {...rest} />;

export function MoneyInput({ className, wrapClass, ...rest }: InputHTMLAttributes<HTMLInputElement> & { wrapClass?: string }) {
  return (
    <span className={clsx("relative block", wrapClass)}>
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-ink-3" aria-hidden>$</span>
      <input inputMode="decimal" autoComplete="off" placeholder="0" className={clsx("field num !pl-7", className)} {...rest} />
    </span>
  );
}

export function Switch({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <label htmlFor={id} className="cursor-pointer"><span className="block font-medium">{label}</span>{hint && <span className="mt-0.5 block text-sm text-ink-2">{hint}</span>}</label>
      <button id={id} type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={clsx("relative mt-0.5 h-[26px] w-[44px] shrink-0 rounded-full transition-colors", checked ? "bg-accent-fill" : "bg-muted/60")}>
        <span className={clsx("absolute left-[3px] top-[3px] h-5 w-5 rounded-full bg-white shadow transition-transform", checked && "translate-x-[18px]")} />
      </button>
    </div>
  );
}

// --- dialogs -----------------------------------------------------------------

export function Dialog({ open, onClose, title, side, children }: { open: boolean; onClose: () => void; title: string; side?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) { el.showModal(); document.documentElement.style.overflow = "hidden"; }
    if (!open && el.open) el.close();
    return () => { document.documentElement.style.overflow = ""; };
  }, [open]);
  const pressedOutside = useRef(false);
  return (
    <dialog ref={ref} aria-labelledby={titleId} onClose={onClose}
      onPointerDown={(e) => { pressedOutside.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (pressedOutside.current && e.target === e.currentTarget) onClose(); }}
      className={clsx("max-h-[calc(100dvh-24px)] w-full max-w-none overflow-y-auto bg-panel p-0 shadow-float",
        "max-sm:mb-0 max-sm:rounded-t-[24px]",
        side ? "dialog-side sm:my-3 sm:mr-3 sm:ml-auto sm:h-[calc(100dvh-24px)] sm:max-w-[430px] sm:rounded-panel" : "dialog-center sm:max-w-[480px] sm:rounded-panel")}>
      {open && (
        <div className="p-5 pb-[calc(20px+env(safe-area-inset-bottom))] sm:p-6">
          <div className="mb-4 flex items-start justify-between gap-3">
            <h2 id={titleId} className="pt-1 text-xl tracking-tight">{title}</h2>
            <IconButton label="Close" onClick={onClose} className="-mr-2"><X size={19} /></IconButton>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

/** For things that can't be undone. Everything else just happens, with an Undo. */
export function Confirm({ open, onClose, title, children, action, onConfirm, busy }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; action: string; onConfirm: () => void; busy?: boolean;
}) {
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <div className="text-ink-2">{children}</div>
      <div className="mt-6 flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button variant="danger" busy={busy} onClick={onConfirm}>{action}</Button></div>
    </Dialog>
  );
}

/** A panel anchored to a button. The browser handles Escape and clicking away. */
export function Popover({ button, buttonClassName, label, width = 264, align = "start", children }: {
  button: ReactNode; buttonClassName?: string; label?: string; width?: number; align?: "start" | "end"; children: (close: () => void) => ReactNode;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const b = trigger.current?.getBoundingClientRect(), p = panel.current;
      if (!b || !p) return;
      const h = p.offsetHeight, below = window.innerHeight - b.bottom - 14;
      const top = below >= h || below >= b.top ? b.bottom + 6 : b.top - h - 6;
      p.style.top = `${Math.max(8, Math.min(top, window.innerHeight - h - 8))}px`;
      p.style.left = `${Math.max(8, Math.min(align === "end" ? b.right - width : b.left, window.innerWidth - width - 8))}px`;
      p.style.visibility = "visible";
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(panel.current!);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => { watch.disconnect(); window.removeEventListener("scroll", place, true); window.removeEventListener("resize", place); };
  }, [open, align, width]);

  return (
    <>
      <button ref={trigger} type="button" popoverTarget={id} aria-label={label} title={label} aria-expanded={open} aria-haspopup="dialog" className={buttonClassName}>{button}</button>
      <div ref={panel} id={id} popover="auto" style={{ width, visibility: "hidden" }}
        onBeforeToggle={(e) => { if (e.newState === "open") e.currentTarget.style.visibility = "hidden"; }}
        onToggle={(e) => setOpen(e.newState === "open")}
        className="fixed inset-auto m-0 max-h-[min(420px,calc(100dvh-16px))] overflow-y-auto rounded-2xl border border-line bg-panel p-1.5 shadow-float">
        {open && children(() => { panel.current?.hidePopover(); trigger.current?.focus(); })}
      </div>
    </>
  );
}

export type MenuItem = { label: string; icon?: ReactNode; onSelect: () => void; danger?: boolean };
export function Menu({ label, items, button, buttonClassName }: { label: string; items: MenuItem[]; button: ReactNode; buttonClassName?: string }) {
  return (
    <Popover button={button} label={label} width={220} align="end"
      buttonClassName={buttonClassName ?? "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-control text-ink-2 hover:bg-sunken hover:text-ink"}>
      {(close) => items.map((i) => (
        <button key={i.label} type="button" onClick={() => { close(); i.onSelect(); }}
          className={clsx("flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm hover:bg-sunken", i.danger && "text-bad")}>
          {i.icon}{i.label}
        </button>
      ))}
    </Popover>
  );
}

// --- showing things ------------------------------------------------------------

/** Money out is plain; money in gets a plus and a colour. */
export function Amount({ value, className }: { value: number; className?: string }) {
  const income = value < 0;
  return <span className={clsx("num whitespace-nowrap", income && "text-good", className)}>{income ? `+${usdc(-value)}` : usdc(value)}</span>;
}

/** How much of a budget is used. The notch marks where an even pace would be today. */
export function Meter({ value, max, pace, label, tone }: { value: number; max: number; pace?: number | null; label: string; tone?: "accent" | "good" }) {
  const over = value > max + 0.005 && tone !== "good";
  const share = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return (
    <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={Math.round(max)} aria-valuenow={Math.round(Math.min(value, max))} aria-valuetext={`${Math.round(max > 0 ? (value / max) * 100 : 0)}%`} className="relative h-2">
      <div className="h-full overflow-hidden rounded-full bg-sunken">
        <div className="meter-fill h-full rounded-full transition-[width] duration-300" style={{ width: `${share * 100}%`, minWidth: value > 0 ? 6 : 0, background: over ? "rgb(var(--bad))" : tone === "good" ? "var(--c-income)" : "var(--c-spending)" }} />
      </div>
      {pace != null && pace > 0.01 && pace < 0.99 && <span aria-hidden className="absolute -top-1 h-4 w-0.5 -translate-x-1/2 rounded-full bg-ink-3" style={{ left: `${pace * 100}%` }} />}
    </div>
  );
}

const NOTE = {
  bad: { box: "bg-bad-soft", icon: "text-bad", Icon: CircleAlert },
  warn: { box: "bg-warn-soft", icon: "text-warn", Icon: TriangleAlert },
  info: { box: "bg-accent-soft", icon: "text-accent", Icon: Info },
};
export function Note({ tone, title, children, action, className }: { tone: keyof typeof NOTE; title: ReactNode; children?: ReactNode; action?: ReactNode; className?: string }) {
  const { box, icon, Icon } = NOTE[tone];
  return (
    <div className={clsx("flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl px-4 py-3", box, className)}>
      <Icon size={19} className={clsx("shrink-0 self-start mt-[3px]", icon)} aria-hidden />
      <div className="min-w-0 flex-1 basis-52"><p className="font-medium">{title}</p>{children && <div className="text-sm text-ink-2">{children}</div>}</div>
      {action}
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center px-4 py-10 text-center">
      <p className="text-lg font-semibold">{title}</p>
      {children && <p className="mt-1.5 text-ink-2">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export const Skeleton = ({ className }: { className?: string }) => <div aria-hidden className={clsx("animate-pulse rounded-panel bg-panel", className)} />;

/** Loading, failed, or ready: every page goes through here so none can hang on a blank screen. */
export function Loaded<T>({ data, error, skeleton, children }: { data: T | undefined; error?: Error; skeleton?: ReactNode; children: (data: T) => ReactNode }) {
  if (data) return <>{children(data)}</>;
  if (error) return <Panel><Empty title="This page couldn't load" action={<Button variant="primary" onClick={() => window.location.reload()}>Try again</Button>}>{error.message}</Empty></Panel>;
  return <div aria-busy="true" aria-label="Loading">{skeleton ?? <div className="space-y-4"><Skeleton className="h-28" /><Skeleton className="h-96" /></div>}</div>;
}

export function Disclosure({ summary, children }: { summary: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="inline-flex items-center gap-1 rounded text-sm font-medium text-ink-2 hover:text-ink">
        {summary}<ChevronDown size={16} className={clsx("transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      <div id={id} hidden={!open}>{open && children}</div>
    </div>
  );
}
