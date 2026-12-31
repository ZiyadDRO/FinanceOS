import { api, readBody } from "@/lib/api";
import { undoCategory, type Undo } from "@/lib/recategorize-actions";

/** Puts categories back the way they were. */
export const POST = api(async (req) => undoCategory(await readBody<Undo>(req)));
