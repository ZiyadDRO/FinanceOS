"use client";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { monthName, shiftMonth } from "@/lib/dates";
import { Button, IconButton } from "./ui";

export function MonthSwitcher({ month, onChange, min, max, now }: { month: string; onChange: (m: string) => void; min?: string; max?: string; /** Adds a way back to this month. */ now?: string }) {
  return (
    <div className="flex items-center gap-1">
      <IconButton label="Previous month" disabled={min !== undefined && month <= min} onClick={() => onChange(shiftMonth(month, -1))}><ChevronLeft size={19} /></IconButton>
      <span aria-live="polite" className="min-w-[136px] text-center font-medium">{monthName(month)}</span>
      <IconButton label="Next month" disabled={max !== undefined && month >= max} onClick={() => onChange(shiftMonth(month, 1))}><ChevronRight size={19} /></IconButton>
      {now && month !== now && <Button size="sm" variant="ghost" onClick={() => onChange(now)}>Today</Button>}
    </div>
  );
}
