import type { ReactNode } from "react";

// Shows the little formatting the copilot uses (bold, code, lists) as real
// elements. Nothing is ever inserted as HTML.

function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) =>
    part.startsWith("**") && part.length > 4 ? <strong key={i} className="font-semibold">{part.slice(2, -2)}</strong>
      : part.startsWith("`") && part.length > 2 ? <span key={i} className="num">{part.slice(1, -1)}</span> : part);
}

export function RichText({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let items: ReactNode[] = [], ordered = false;
  const flush = () => {
    if (!items.length) return;
    const List = ordered ? "ol" : "ul";
    blocks.push(<List key={blocks.length} className={ordered ? "list-decimal space-y-1 pl-5" : "list-disc space-y-1 pl-5"}>{items}</List>);
    items = [];
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim(), bullet = line.match(/^[-*•]\s+(.*)$/), number = line.match(/^\d+[.)]\s+(.*)$/);
    if (bullet || number) {
      if (items.length && ordered !== Boolean(number)) flush();
      ordered = Boolean(number);
      items.push(<li key={items.length}>{inline((bullet ?? number)![1])}</li>);
      continue;
    }
    flush();
    if (line) blocks.push(<p key={blocks.length}>{inline(line.replace(/^#{1,6}\s+/, ""))}</p>);
  }
  flush();
  return <div className="space-y-2.5">{blocks}</div>;
}
