import { Told } from "@/components/my-team/card";

export type Said = { saved?: string; deleted?: string; error?: string };

/** What just happened, from ?saved=1, ?deleted=1 or ?error=... in the address. */
export const Flash = ({ sp, saved = "Saved. The site shows it now.", deleted = "Deleted." }: { sp: Said; saved?: string; deleted?: string }) =>
  <Told sp={{ error: sp.error, done: sp.saved ? saved : sp.deleted ? deleted : undefined }} />;
