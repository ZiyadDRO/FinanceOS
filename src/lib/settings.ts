import { db } from "./db";

/** Small values that belong to the whole app, stored as JSON. */
export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await db.setting.findUnique({ where: { key } });
  if (!row) return fallback;
  try { return JSON.parse(row.value) as T; } catch { return fallback; }
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  const json = JSON.stringify(value);
  await db.setting.upsert({ where: { key }, update: { value: json }, create: { key, value: json } });
}

/** Categories that were renamed or removed: old name → where its transactions go now. */
export const getAliases = () => getSetting<Record<string, string>>("categoryAliases", {});

export function resolveAlias(category: string, aliases: Record<string, string>): string {
  let name = category;
  for (let i = 0; i < 10 && Object.hasOwn(aliases, name); i++) name = aliases[name];
  return name;
}
