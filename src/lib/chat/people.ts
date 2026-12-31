import type { History } from "@/lib/history";
import { teamLook } from "@/lib/teams";
import type { Person } from "./types";

/** Every manager who can be in the chat, by name. */
export const chatPeople = (h: History): Person[] => h.franchises.filter((f) => f.active).map((f) => {
  const last = h.teamSeasons.filter((t) => t.franchise_id === f.id).sort((a, b) => b.year - a.year)[0];
  return { id: f.id, name: last?.manager_label ?? f.name, team: f.name, slug: f.slug, look: teamLook(f.slug) };
}).sort((a, b) => a.name.localeCompare(b.name));
