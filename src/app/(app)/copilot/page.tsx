"use client";
import clsx from "clsx";
import { ArrowUp, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { RichText } from "@/components/rich-text";
import { toast, toastError, useAction } from "@/components/toast";
import { Button, Confirm, Loaded, Note, PageHeader, Panel } from "@/components/ui";
import { send, useApi } from "@/lib/client";

type Data = { enabled: boolean; messages: { id: string; role: string; content: string }[] };
const IDEAS = ["Can I afford a $900 purchase this month?", "Where can I cut back?", "How does this month compare to last month?", "What bills are coming up?", "How much do I spend on eating out?", "Am I on track with my budgets?"];

export default function Copilot() {
  const { data, error } = useApi<Data>("/api/copilot");
  const [text, setText] = useState("");
  const [asking, setAsking] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [busy, run] = useAction();
  const end = useRef<HTMLDivElement>(null), input = useRef<HTMLTextAreaElement>(null);
  const count = data?.messages.length ?? 0;
  useEffect(() => { if (count || asking) end.current?.scrollIntoView({ block: "end" }); }, [count, asking]);

  const ask = async (question: string) => {
    const q = question.trim();
    if (!q || asking) return;
    setAsking(q); setText("");
    try { await send("POST", "/api/copilot", { message: q }); } catch (e) { toastError(e); setText(q); } // keep the question so it isn't lost
    setAsking(null);
    input.current?.focus();
  };

  return (
    <>
      <PageHeader title="Copilot">{count > 0 && <Button onClick={() => setClearing(true)}><Trash2 size={16} aria-hidden />Clear chat</Button>}</PageHeader>
      <Loaded data={data} error={error}>
        {(d) => (
          <div className="mx-auto max-w-3xl">
            {!d.enabled && <Note tone="info" className="mb-4" title="The copilot isn't set up">Add a free Groq key as GROQ_API_KEY in the .env file, then restart FinanceOS.</Note>}
            <Panel className="flex min-h-[calc(100dvh-270px)] flex-col lg:min-h-[calc(100dvh-190px)]">
              <div className="flex-1 space-y-5" aria-live="polite">
                {count === 0 && !asking && (
                  <div className="py-6">
                    <p className="text-xl font-semibold tracking-tight">Ask about your money</p>
                    <p className="mt-1.5 max-w-lg text-ink-2">Answers come from your own accounts, budgets and bills.</p>
                    <div className="mt-6 flex flex-col items-start gap-2">{IDEAS.map((i) => <button key={i} type="button" disabled={!d.enabled} onClick={() => ask(i)} className="rounded-2xl bg-sunken px-4 py-2.5 text-left hover:bg-line disabled:opacity-55">{i}</button>)}</div>
                  </div>
                )}
                {d.messages.map((m) => <Message key={m.id} role={m.role} text={m.content} />)}
                {asking && <><Message role="user" text={asking} /><p className="flex items-center gap-1.5 text-ink-2" role="status"><span className="sr-only">Working it out</span>{[0, 1, 2].map((i) => <span key={i} aria-hidden className="h-2 w-2 animate-pulse rounded-full bg-ink-3" style={{ animationDelay: `${i * 180}ms` }} />)}</p></>}
                <div ref={end} className="scroll-mb-40" />
              </div>
              <form onSubmit={(e) => { e.preventDefault(); void ask(text); }} className="sticky bottom-[calc(76px+env(safe-area-inset-bottom))] mt-5 bg-panel pt-2 lg:bottom-4">
                <div className="flex items-end gap-2 rounded-[18px] border border-line bg-panel p-1.5 focus-within:border-accent">
                  <textarea ref={input} rows={1} value={text} maxLength={2000} disabled={!d.enabled} onChange={(e) => setText(e.target.value)} aria-label="Your question" placeholder="Ask a question"
                    className="max-h-40 min-h-[40px] flex-1 resize-none bg-transparent px-2.5 py-2 !outline-none placeholder:text-ink-3 [field-sizing:content]"
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(text); } }} />
                  <button type="submit" aria-label="Send" disabled={!text.trim() || asking !== null || !d.enabled} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-fill text-white hover:bg-accent-hover disabled:opacity-40"><ArrowUp size={19} /></button>
                </div>
                <p className="px-2 pb-1 pt-2 text-xs text-ink-2">Each question sends a summary of your finances to Groq to get an answer. Account numbers and the names of people you&apos;ve paid are left out. It can make mistakes.</p>
              </form>
            </Panel>
          </div>
        )}
      </Loaded>
      <Confirm open={clearing} onClose={() => setClearing(false)} title="Clear this chat?" action="Clear chat" busy={busy} onConfirm={() => run(async () => { await send("DELETE", "/api/copilot"); setClearing(false); toast("Chat cleared"); })}>Your questions and its answers are deleted from this computer.</Confirm>
    </>
  );
}

const Message = ({ role, text }: { role: string; text: string }) => (
  <div className={clsx("max-w-[88%]", role === "user" && "ml-auto w-fit whitespace-pre-wrap rounded-[20px] rounded-br-md bg-accent-fill px-4 py-2.5 text-white")}>{role === "user" ? text : <RichText text={text} />}</div>
);
