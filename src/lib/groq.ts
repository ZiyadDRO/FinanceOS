export const groqEnabled = Boolean(process.env.GROQ_API_KEY);

const API = "https://api.groq.com/openai/v1/chat/completions";
const DEFAULT_MODEL = "openai/gpt-oss-120b";
/** Model families Groq has shut down. A setting that still names one uses the default instead. */
const RETIRED = [/^meta-llama\/llama-4/, /^llama-?3/, /^llama3/, /^mixtral/, /^gemma/, /^deepseek-r1/, /^qwen-/];

let model = process.env.GROQ_MODEL?.trim() || DEFAULT_MODEL;
if (RETIRED.some((re) => re.test(model))) model = DEFAULT_MODEL;

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

class GroqError extends Error {
  constructor(public status: number, public code: string | null, message: string) { super(message); }
}

export async function ask(messages: ChatMessage[]): Promise<string> {
  try {
    return await complete(messages);
  } catch (e) {
    // If Groq retires the chosen model, carry on with the default one.
    const gone = e instanceof GroqError && (e.code === "model_decommissioned" || e.code === "model_not_found");
    if (!gone || model === DEFAULT_MODEL) throw e;
    model = DEFAULT_MODEL;
    return complete(messages);
  }
}

async function complete(messages: ChatMessage[]): Promise<string> {
  const res = await fetch(API, {
    method: "POST", signal: AbortSignal.timeout(60_000),
    headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model, messages, temperature: 0.2, max_completion_tokens: 4000,
      ...(model.startsWith("openai/gpt-oss") ? { reasoning_effort: "medium" } : {}),
    }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new GroqError(res.status, json?.error?.code ?? null, json?.error?.message ?? res.statusText);
  return json?.choices?.[0]?.message?.content?.trim() ?? "";
}

export function groqProblem(e: unknown): string {
  if ((e as Error)?.name === "TimeoutError") return "Groq took too long to answer. Try again.";
  if (!(e instanceof GroqError)) return "Couldn't reach Groq. Check your internet connection.";
  if (e.status === 401) return "Groq didn't accept your API key. Check GROQ_API_KEY in .env, then restart FinanceOS.";
  if (e.status === 429) return "You've reached Groq's limit for now. Try again in a minute.";
  if (e.status === 413) return "That conversation is too long for Groq. Clear it and ask again.";
  return "Groq couldn't answer that just now. Try again in a moment.";
}
