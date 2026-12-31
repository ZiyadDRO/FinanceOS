"use client";
import { useEffect, useRef, useState } from "react";
import { usePlaidLink, type PlaidLinkOnSuccessMetadata } from "react-plaid-link";
import { ApiError, send } from "@/lib/client";
import { useSync } from "./sync";
import { toast, toastError } from "./toast";
import { Confirm } from "./ui";

type Finish = { public_token?: string; institution?: string; accounts?: { mask: string | null }[]; connection?: string; allowDuplicate?: boolean };

/** Connecting a bank through Plaid, or signing in to one again. */
export function useBankLink() {
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [duplicate, setDuplicate] = useState<{ body: Finish; message: string } | null>(null);
  const connection = useRef<string | undefined>(undefined);
  const { sync } = useSync();

  const finish = async (body: Finish) => {
    setBusy(true);
    try {
      const { institution } = await send<{ institution: string | null }>("POST", "/api/plaid/exchange-token", body);
      setDuplicate(null);
      toast(institution ? `${institution} is connected. Fetching your transactions…` : "Signed in again. Catching up…");
      await sync();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setDuplicate({ body, message: e.message }); else toastError(e);
    } finally { setBusy(false); }
  };

  const { open, ready, error } = usePlaidLink({
    token,
    onSuccess: (public_token: string, meta: PlaidLinkOnSuccessMetadata) => {
      setToken(null);
      void finish(connection.current ? { connection: connection.current } : { public_token, institution: meta.institution?.name ?? "Bank", accounts: meta.accounts.map((a) => ({ mask: a.mask })) });
    },
    onExit: (err) => { setToken(null); setBusy(false); if (err) toastError(err.display_message || "The bank connection was cancelled."); },
  });
  useEffect(() => { if (token && ready) open(); }, [token, ready, open]);
  useEffect(() => { if (error) { setBusy(false); setToken(null); toastError("Plaid's sign-in window couldn't load. Check your internet connection."); } }, [error]);

  const connect = async (existing?: string) => {
    connection.current = existing;
    setBusy(true);
    try { setToken((await send<{ link_token: string }>("POST", "/api/plaid/create-link-token", { connection: existing })).link_token); }
    catch (e) { setBusy(false); toastError(e); }
  };

  const dialog = (
    <Confirm open={duplicate !== null} onClose={() => setDuplicate(null)} title="You already have this account" action="Add it anyway" busy={busy} onConfirm={() => duplicate && finish({ ...duplicate.body, allowDuplicate: true })}>
      {duplicate?.message}
    </Confirm>
  );
  return { connect, busy, dialog };
}
