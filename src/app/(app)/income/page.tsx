import { redirect } from "next/navigation";

/** This page became part of Transactions. Old bookmarks still work. */
export default function Income() {
  redirect("/transactions?flow=income");
}
