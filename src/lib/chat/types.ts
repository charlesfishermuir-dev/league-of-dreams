import type { Look } from "@/lib/teams";

/** A channel, or a matchup's thread when the last five are filled in. */
export type Channel = {
  id: number; slug: string; topic: string; archived: boolean; position: number;
  year: number | null; period: number | null; week: string | null; home_id: number | null; away_id: number | null;
};
export const CHANNEL = "id,slug,topic,archived,position,year,period,week,home_id,away_id";
/** Someone who can be in the chat: a manager's name and their team, never an email. */
export type Person = { id: number; name: string; team: string; slug: string; look: Look };
export type Reaction = { emoji: string; franchise_id: number; user_id: string };
/** A finished trade, pickup or drop that posted itself. A player without an id is a draft pick. */
export type Moved = { id: number | null; name: string; note: string | null };
export type Move = { type: "trade" | "claim" | "drop"; teams: { id: number; name: string; in: Moved[]; out: Moved[] }[] };
/** Choices are known by their place in the list, from 0. `closes` is when voting stops or stopped; without one it stays open. */
export type Poll = { options: string[]; multi: boolean; closes: string | null };
export type Vote = { franchise_id: number; option: number };
export type Message = {
  id: number; channel_id: number; author_id: string | null; client_id: string; franchise_id: number; author: string;
  body: string; image_path: string | null; image_w: number | null; image_h: number | null; reply_to: number | null;
  created_at: string; edited_at: string | null; deleted_at: string | null; pinned_at: string | null; rev: number;
  move: Move | null; poll: Poll | null; chat_votes: Vote[];
  chat_reactions: Reaction[];
  reply: { id: number; author: string; body: string; image_path: string | null; deleted_at: string | null } | null;
};
export type Unread = { channel_id: number; unread: number; mentions: number; last_read: number };
/** Written here but not confirmed by the database yet. */
export type Waiting = {
  client_id: string; channel_id: number; body: string; reply_to: number | null; at: number;
  image?: { path: string | null; w: number; h: number; preview: string } | null; error?: string;
};

export const MESSAGE = "id,channel_id,author_id,client_id,franchise_id,author,body,image_path,image_w,image_h,reply_to,created_at,edited_at,deleted_at,pinned_at,rev,move,poll,chat_votes(franchise_id,option),chat_reactions(emoji,franchise_id,user_id),reply:reply_to(id,author,body,image_path,deleted_at)";
