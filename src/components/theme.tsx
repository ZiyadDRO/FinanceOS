"use client";
import { useSyncExternalStore } from "react";

export type Theme = "light" | "dark" | "system";
const KEY = "financeos-theme";

/** Runs before the page is drawn, so it never flashes the wrong colours. */
export const THEME_SCRIPT = `(function(){var m=matchMedia("(prefers-color-scheme: dark)");function a(){var t=null;try{t=localStorage.getItem("${KEY}")}catch(e){}
document.documentElement.dataset.theme=t==="light"||t==="dark"?t:m.matches?"dark":"light"}a();m.addEventListener("change",a);addEventListener("storage",a);addEventListener("financeos:theme",a)})()`;

const read = (): Theme => {
  const t = localStorage.getItem(KEY);
  return t === "light" || t === "dark" ? t : "system";
};
const subscribe = (l: () => void) => {
  window.addEventListener("financeos:theme", l);
  window.addEventListener("storage", l);
  return () => { window.removeEventListener("financeos:theme", l); window.removeEventListener("storage", l); };
};

export const useTheme = () => useSyncExternalStore<Theme>(subscribe, read, () => "system");
export function setTheme(t: Theme) {
  if (t === "system") localStorage.removeItem(KEY); else localStorage.setItem(KEY, t);
  window.dispatchEvent(new Event("financeos:theme"));
}
