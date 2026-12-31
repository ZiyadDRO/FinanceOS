import type { Config } from "tailwindcss";

// Every colour is a variable set in globals.css, so light and dark share one set of names.
const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;
const tokens = [
  "bg", "panel", "sunken", "line", "ink", "ink-2", "ink-3", "accent", "accent-fill", "accent-hover", "accent-soft",
  "good", "good-soft", "warn", "warn-soft", "bad", "bad-soft", "hero", "muted",
];

const config: Config = {
  darkMode: ["selector", '[data-theme="dark"]'],
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: Object.fromEntries(tokens.map((t) => [t, token(t)])),
      fontFamily: { sans: ["var(--font-figtree)", "system-ui", "sans-serif"] },
      fontSize: {
        xs: ["12.5px", "18px"], sm: ["14px", "20px"], base: ["15px", "22px"], lg: ["17px", "24px"],
        xl: ["20px", "26px"], "2xl": ["25px", "31px"], "3xl": ["34px", "40px"], display: ["52px", "56px"],
      },
      borderRadius: { panel: "20px", control: "11px" },
      boxShadow: { float: "0 1px 2px rgb(0 0 0 / .06), 0 12px 32px -8px rgb(0 0 0 / .22)" },
    },
  },
  plugins: [],
};
export default config;
