"use client";
import { useEffect } from "react";

/** Sets up the page that shows instead of the browser's "site can't be reached" while FinanceOS is starting. */
export function WaitingPage() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => null);
  }, []);
  return null;
}
