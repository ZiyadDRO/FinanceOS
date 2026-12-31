"use client";
import { CheckCircle2, CircleAlert, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { send } from "@/lib/client";

// Short confirmations at the bottom of the screen, with a way to undo.

type Toast = { id: number; text: string; tone: "good" | "bad"; action?: { label: string; run: () => unknown } };

let list: Toast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const update = (next: Toast[]) => { list = next; listeners.forEach((l) => l()); };
const dismiss = (id: number) => update(list.filter((t) => t.id !== id));

export function toast(text: string, action?: Toast["action"]) {
  update([...list.slice(-2), { id: nextId++, text, tone: "good", action }]);
}
export function toastError(e: unknown) {
  update([...list.slice(-2), { id: nextId++, text: e instanceof Error ? e.message : String(e), tone: "bad" }]);
}

/** Runs something that can fail. Failures become a message; the button shows it's working. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const run = async (job: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    try { await job(); return true; } catch (e) { toastError(e); return false; } finally { setBusy(false); }
  };
  return [busy, run] as const;
}

/** Deletes something, and offers to put it back. */
export async function removeWithUndo(path: string, body: unknown, text: string, restore: (removed: never) => unknown) {
  try {
    const removed = await send<never>("DELETE", path, body);
    toast(text, { label: "Undo", run: () => send("POST", path, restore(removed)) });
  } catch (e) { toastError(e); }
}

export function Toaster() {
  const toasts = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => list, () => list);
  const box = useRef<HTMLDivElement>(null);
  // In the top layer, so it shows above an open dialog too.
  useEffect(() => { const el = box.current; if (!el) return; if (toasts.length) { if (el.matches(":popover-open")) el.hidePopover(); el.showPopover(); } else if (el.matches(":popover-open")) el.hidePopover(); }, [toasts]);
  return (
    <div ref={box} popover="manual" role="status" aria-live="polite"
      className="inset-x-0 bottom-[calc(76px+env(safe-area-inset-bottom))] top-auto m-0 mx-auto w-full max-w-md flex-col items-center gap-2 overflow-visible bg-transparent px-4 [&:popover-open]:flex lg:bottom-6">
      {toasts.map((t) => <ToastCard key={t.id} toast={t} />)}
    </div>
  );
}

function ToastCard({ toast: t }: { toast: Toast }) {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(() => dismiss(t.id), t.action || t.tone === "bad" ? 8000 : 4000);
    return () => clearTimeout(timer);
  }, [paused, t]);
  const Icon = t.tone === "bad" ? CircleAlert : CheckCircle2;
  return (
    <div onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}
      className="flex w-full animate-rise items-center gap-3 rounded-2xl bg-[#1d2026] py-2.5 pl-4 pr-2 text-sm text-white shadow-float dark:bg-[#33373f]">
      <Icon size={18} className={t.tone === "bad" ? "shrink-0 text-[#ff8a8a]" : "shrink-0 text-[#6fd6a5]"} aria-hidden />
      <span className="min-w-0 flex-1 py-1">{t.text}</span>
      {t.action && (
        <button className="shrink-0 rounded-lg px-2.5 py-1.5 font-semibold text-[#a9c1ff] hover:bg-white/10"
          onClick={async () => { dismiss(t.id); try { await t.action!.run(); } catch (e) { toastError(e); } }}>{t.action.label}</button>
      )}
      <button aria-label="Dismiss" className="shrink-0 rounded-lg p-2 text-white/70 hover:bg-white/10 hover:text-white" onClick={() => dismiss(t.id)}><X size={16} /></button>
    </div>
  );
}
