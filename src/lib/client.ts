"use client";
import useSWR, { mutate } from "swr";

// Talking to the server from the browser.

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export const ONLINE_EVENT = "financeos:online";

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method, headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    window.dispatchEvent(new CustomEvent(ONLINE_EVENT, { detail: false }));
    throw new ApiError("FinanceOS isn't answering. It may still be starting.", 0);
  }
  window.dispatchEvent(new CustomEvent(ONLINE_EVENT, { detail: true }));
  if (res.status === 401 && window.location.pathname !== "/login") {
    const here = window.location.pathname + window.location.search;
    window.location.href = here === "/" ? "/login" : `/login?next=${encodeURIComponent(here)}`;
    return new Promise<T>(() => {}); // the page is on its way out
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(json?.error ?? "Something went wrong. Try again.", res.status);
  return json as T;
}

export function useApi<T>(path: string | null, options: { refreshInterval?: number | ((latest?: T) => number) } = {}) {
  const { data, error, isLoading, isValidating } = useSWR<T, ApiError>(path, (p: string) => request<T>("GET", p), {
    keepPreviousData: true, revalidateOnFocus: true, focusThrottleInterval: 60_000, dedupingInterval: 1500,
    shouldRetryOnError: (e: ApiError) => e.status === 0 || e.status >= 500, errorRetryInterval: 3000, ...options,
  });
  return { data, error, isLoading, isValidating };
}

/** Everything on screen comes from the same facts, so any change refreshes all of it. */
export const refreshAll = () => mutate(() => true);

export async function send<T = unknown>(method: "POST" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T> {
  const result = await request<T>(method, path, body ?? {});
  await refreshAll();
  return result;
}
