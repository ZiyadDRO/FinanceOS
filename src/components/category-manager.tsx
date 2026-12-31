"use client";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { send } from "@/lib/client";
import { CategoryIcon, useCategories, type Category } from "./category";
import { toast, useAction } from "./toast";
import { Button, Dialog, Field, IconButton, Input, Select } from "./ui";

const MEANS: Record<string, string> = { spending: "Spending", income: "Income", transfer: "Not counted", investing: "Investing", cash: "Cash from an ATM" };

/** Add, rename or remove categories. Renaming moves everything along with it. */
export function CategoryManager({ open, onClose }: { open: boolean; onClose: () => void }) {
  const categories = useCategories() ?? [];
  const [editing, setEditing] = useState<Category | "new" | null>(null);
  const [removing, setRemoving] = useState<Category | null>(null);
  const close = () => { setEditing(null); setRemoving(null); onClose(); };
  const yours = categories.filter((c) => !c.builtIn), builtIn = categories.filter((c) => c.builtIn);
  const title = removing ? `Delete ${removing.name}?` : editing === "new" ? "New category" : editing ? "Edit category" : "Categories";
  const count = (c: Category) => (c.count ? `${c.count} transaction${c.count === 1 ? "" : "s"}` : "Not used yet");
  return (
    <Dialog side open={open} onClose={close} title={title}>
      {removing ? <Remove category={removing} others={categories} onDone={() => setRemoving(null)} />
        : editing ? <Edit category={editing === "new" ? null : editing} onDone={() => setEditing(null)} />
        : (
          <>
            <Button variant="primary" size="sm" onClick={() => setEditing("new")}><Plus size={16} aria-hidden />New category</Button>
            <ul className="mt-4">
              {yours.map((c) => (
                <li key={c.name} className="flex items-center gap-3 py-2">
                  <CategoryIcon name={c.name} />
                  <div className="min-w-0 flex-1"><p className="truncate font-medium">{c.name}</p><p className="text-sm text-ink-2">{count(c)}{c.kind !== "spending" && ` · ${MEANS[c.kind]}`}</p></div>
                  <IconButton label={`Edit ${c.name}`} onClick={() => setEditing(c)}><Pencil size={16} /></IconButton>
                  <IconButton label={`Delete ${c.name}`} onClick={() => setRemoving(c)}><Trash2 size={16} /></IconButton>
                </li>
              ))}
            </ul>
            <h3 className="mb-1 mt-5 text-sm text-ink-2">Always here, because your totals depend on them</h3>
            <ul>{builtIn.map((c) => <li key={c.name} className="flex items-center gap-3 py-2"><CategoryIcon name={c.name} /><div><p className="font-medium">{c.name}</p><p className="text-sm text-ink-2">{count(c)}</p></div></li>)}</ul>
          </>
        )}
    </Dialog>
  );
}

function Edit({ category, onDone }: { category: Category | null; onDone: () => void }) {
  const [name, setName] = useState(category?.name ?? "");
  const [kind, setKind] = useState<string>(category?.kind ?? "spending");
  const [busy, run] = useAction();
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault();
      const ok = await run(() => (category ? send("PATCH", "/api/categories", { name: category.name, to: name, kind }) : send("POST", "/api/categories", { name, kind })));
      if (ok) { toast(category ? "Category updated" : `${name.trim()} added`); onDone(); }
    }}>
      <Field label="Name">{(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required autoFocus />}</Field>
      <Field label="Counts as" hint={kind === "transfer" ? "Left out of spending and income." : undefined}>
        {(id) => <Select id={id} value={kind} onChange={(e) => setKind(e.target.value)}><option value="spending">Spending</option><option value="income">Income</option><option value="transfer">Neither, it moves between my own accounts</option></Select>}
      </Field>
      {category && category.count > 0 && <p className="text-sm text-ink-2">Its {category.count} transactions, budget and rules keep up with the new name.</p>}
      <div className="flex justify-end gap-2 pt-1"><Button onClick={onDone}>Back</Button><Button type="submit" variant="primary" busy={busy}>{category ? "Save" : "Add category"}</Button></div>
    </form>
  );
}

function Remove({ category, others, onDone }: { category: Category; others: Category[]; onDone: () => void }) {
  const [moveTo, setMoveTo] = useState("Uncategorized");
  const [busy, run] = useAction();
  return (
    <div className="space-y-5">
      {category.count > 0 ? (
        <Field label={`Move its ${category.count} transaction${category.count === 1 ? "" : "s"} to`} hint="Its budget is removed, and future transactions go to the same place.">
          {(id) => <Select id={id} value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>{others.filter((c) => c.name !== category.name && c.name !== "Cash").map((c) => <option key={c.name}>{c.name}</option>)}</Select>}
        </Field>
      ) : <p className="text-ink-2">Nothing uses it. If it has a budget, that goes too.</p>}
      <div className="flex justify-end gap-2"><Button onClick={onDone}>Back</Button><Button variant="danger" busy={busy} onClick={async () => { if (await run(() => send("DELETE", "/api/categories", { name: category.name, moveTo }))) { toast(`${category.name} deleted`); onDone(); } }}>Delete category</Button></div>
    </div>
  );
}
