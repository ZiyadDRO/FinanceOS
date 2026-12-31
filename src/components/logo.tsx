/** Three rising steps: also the browser tab icon (src/app/icon.svg). */
export const Logo = ({ size = 28 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="shrink-0">
    <rect width="32" height="32" rx="9" fill="#2257e0" />
    <path d="M7 23.5v-4.2a1.8 1.8 0 0 1 1.8-1.8h3.7v-3.7a1.8 1.8 0 0 1 1.8-1.8H18V9.3a1.8 1.8 0 0 1 1.8-1.8H25v16a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 7 23.5Z" fill="#fff" />
  </svg>
);
