"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { db, listen } from "./live";
import { CHANNEL, MESSAGE, type Channel, type Message, type Unread, type Waiting } from "./types";

const PAGE = 40, BATCH = 200;
/** What's loaded of one channel: an unbroken run of messages, and whether there are more on either side. */
export type Shelf = { list: Message[]; older: boolean; newer: boolean };

const box = (me: string) => `lod-chat-waiting:${me}`;
const isNetwork = (e: { message?: string; code?: string } | null) => !!e && !e.code && /fetch|network|load failed|timed? ?out/i.test(e.message ?? "");
const byId = (a: Message, b: Message) => a.id - b.id;

/**
 * Everything the chat knows, kept in step with the database. Every change there gets a number (rev). We remember the
 * highest one seen and always ask for "everything after", so nothing is missed after a dropped connection.
 */
export function useChat(me: string, first: Channel[], games: Channel[] = []) {
  const [saved, setChannels] = useState(first);
  // Threads nobody has posted in yet stand at the end until the real one takes their place.
  const channels = useMemo(() => [...saved, ...games.filter((g) => !saved.some((x) => x.slug === g.slug))], [saved, games]);
  const [shelves, setShelves] = useState<Record<number, Shelf>>({});
  const [unread, setUnread] = useState<Record<number, Unread>>({});
  const [waiting, setWaiting] = useState<Waiting[]>([]);
  const [live, setLive] = useState<boolean | null>(null);
  const [out, setOut] = useState(false);
  const rev = useRef<number | null>(null), syncing = useRef(false), again = useRef(false), sending = useRef(false);
  const files = useRef(new Map<string, { blob: Blob; ext: string }>());
  const queue = useRef<Waiting[]>([]);
  const shelf = useRef(shelves);
  useEffect(() => { shelf.current = shelves; }, [shelves]);

  /** Changes the list of unsent messages, and keeps it in this browser so closing the page can't lose one. */
  const setQueue = useCallback((next: Waiting[]) => {
    queue.current = next;
    setWaiting(next);
    try {
      localStorage.setItem(box(me), JSON.stringify(next.filter((w) => !w.image || w.image.path).map((w) => (w.image ? { ...w, image: { ...w.image, preview: "" } } : w))));
    } catch { /* private browsing: it still sends, it just can't survive a reload */ }
  }, [me]);

  const settle = useCallback((found: Message[]) => {
    const mine = new Set(found.filter((m) => m.author_id === me).map((m) => m.client_id));
    if (queue.current.some((w) => mine.has(w.client_id))) setQueue(queue.current.filter((w) => !mine.has(w.client_id)));
  }, [me, setQueue]);

  const merge = useCallback((found: Message[]) => {
    if (!found.length) return;
    settle(found);
    setShelves((all) => {
      const next = { ...all };
      for (const id of new Set(found.map((m) => m.channel_id))) {
        const s = next[id];
        if (!s) continue;
        const map = new Map(s.list.map((m) => [m.id, m])), last = s.list.at(-1)?.id ?? 0, gone = new Set<number>();
        for (const m of found.filter((x) => x.channel_id === id)) {
          // A message outside the part we've loaded is left for when someone scrolls there.
          if (!map.has(m.id) && (m.id < last || s.newer)) continue;
          if ((map.get(m.id)?.rev ?? -1) <= m.rev) map.set(m.id, m);
          if (m.deleted_at) gone.add(m.id);
        }
        next[id] = {
          ...s, list: [...map.values()].sort(byId).map((m) => {
            const to = m.reply && found.find((x) => x.id === m.reply!.id);
            return to ? { ...m, reply: { id: to.id, author: to.author, body: to.body, image_path: to.image_path, deleted_at: to.deleted_at } } : m;
          }),
        };
      }
      return next;
    });
  }, [settle]);

  const counts = useCallback(async () => {
    const { data } = await db().rpc("chat_unread");
    if (data) setUnread(Object.fromEntries((data as Unread[]).map((u) => [u.channel_id, u])));
  }, []);

  /** The list of channels. None at all means they were taken off the manager list: the database now shows them nothing at all. */
  const rooms = useCallback(async () => {
    const { data } = await db().from("chat_channels").select(CHANNEL).order("position").order("id", { ascending: false });
    if (!data) return;
    if (data.length) setChannels(data as Channel[]);
    setOut(!data.length);
  }, []);

  /** Ask for everything that changed since last time. Never runs twice at once: a second request waits and runs after. */
  const sync = useCallback(async () => {
    if (syncing.current) { again.current = true; return; }
    syncing.current = true;
    try {
      do {
        again.current = false;
        if (rev.current === null) {
          const { data, error } = await db().from("chat_messages").select("rev").order("rev", { ascending: false }).limit(1);
          if (error) break;
          rev.current = data[0]?.rev ?? 0;
        } else {
          for (;;) {
            const { data, error } = await db().from("chat_messages").select(MESSAGE).gt("rev", rev.current).order("rev").limit(BATCH);
            if (error) break;
            const found = data as unknown as Message[];
            if (found.length) { rev.current = found.at(-1)!.rev; merge(found); }
            if (found.length < BATCH) break;
          }
        }
        await Promise.all([rooms(), counts()]);
      } while (again.current);
    } finally {
      syncing.current = false;
    }
  }, [counts, merge, rooms]);

  /** Sends what's waiting, oldest first. The same id goes with every try, so a retry of one that did arrive changes nothing. */
  const flush = useCallback(async () => {
    if (sending.current) return;
    sending.current = true;
    try {
      for (;;) {
        const w = queue.current.find((x) => !x.error);
        if (!w) break;
        const fail = (error: string) => setQueue(queue.current.map((x) => (x.client_id === w.client_id ? { ...x, error } : x)));
        if (w.channel_id < 0) { // the first message in a matchup's thread makes the thread
          const { data, error } = await db().rpc("chat_open_thread", { p_matchup: -w.channel_id });
          if (error) {
            if (isNetwork(error)) break;
            fail(error.code?.startsWith("P0") ? error.message : "That didn't send.");
            continue;
          }
          await rooms();
          setQueue(queue.current.map((x) => (x.channel_id === w.channel_id ? { ...x, channel_id: data as number } : x)));
          continue;
        }
        let path = w.image?.path ?? null;
        if (w.image && !path) {
          const file = files.current.get(w.client_id);
          if (!file) { fail("The picture was lost. Remove this and try again."); continue; }
          const name = `${me}/${w.client_id}.${file.ext}`;
          const { error } = await db().storage.from("chat").upload(name, file.blob, { contentType: file.blob.type, cacheControl: "31536000" });
          if (error && !/exists|duplicate/i.test(error.message)) {
            if (isNetwork(error)) break;
            fail(/security/i.test(error.message) ? "You're sending pictures too fast. Wait a minute and try again." : "The picture didn't upload.");
            continue;
          }
          path = name;
          setQueue(queue.current.map((x) => (x.client_id === w.client_id && x.image ? { ...x, image: { ...x.image, path } } : x)));
        }
        const { error } = await db().rpc("chat_post", {
          p_client: w.client_id, p_channel: w.channel_id, p_body: w.body, p_reply: w.reply_to, p_image: path, p_w: w.image?.w ?? null, p_h: w.image?.h ?? null,
        });
        if (error) {
          if (isNetwork(error)) break; // no connection: it stays in line for the next try
          fail(error.code?.startsWith("P0") ? error.message : "That didn't send.");
          continue;
        }
        files.current.delete(w.client_id);
        const { data } = await db().from("chat_messages").select(MESSAGE).eq("author_id", me).eq("client_id", w.client_id);
        if (data?.length) merge(data as unknown as Message[]);
        // Confirmed by the database, so it leaves the line even if reading it back failed: the next sync brings it.
        if (queue.current.some((x) => x.client_id === w.client_id)) setQueue(queue.current.filter((x) => x.client_id !== w.client_id));
      }
    } finally {
      sending.current = false;
    }
  }, [me, merge, rooms, setQueue]);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(box(me)) ?? "[]") as Waiting[];
      if (saved.length) setQueue(saved);
    } catch { /* nothing usable saved */ }
    const both = () => { void sync(); void flush(); };
    const stop = listen({ changed: both, status: setLive });
    both(); // don't wait for the live connection to show what's new
    const t = setInterval(() => { if (queue.current.some((w) => !w.error)) void flush(); }, 5000);
    const gone = db().auth.onAuthStateChange((e) => { if (e === "SIGNED_OUT") setOut(true); });
    return () => { stop(); clearInterval(t); gone.data.subscription.unsubscribe(); };
  }, [me, sync, flush, setQueue]);

  const fetchPage = useCallback(async (id: number, side: "latest" | "older" | "newer", from = 0) => {
    let q = db().from("chat_messages").select(MESSAGE).eq("channel_id", id).limit(PAGE + 1);
    q = side === "newer" ? q.gt("id", from).order("id") : q.order("id", { ascending: false });
    if (side === "older") q = q.lt("id", from);
    const { data, error } = await q;
    if (error) throw error;
    const rows = data as unknown as Message[], more = rows.length > PAGE;
    return { rows: rows.slice(0, PAGE).sort(byId), more };
  }, []);

  const latest = useCallback(async (id: number) => {
    const { rows, more } = await fetchPage(id, "latest");
    settle(rows);
    setShelves((s) => ({ ...s, [id]: { list: rows, older: more, newer: false } }));
  }, [fetchPage, settle]);

  const more = useCallback(async (id: number, side: "older" | "newer") => {
    const s = shelf.current[id], from = side === "older" ? s?.list[0]?.id : s?.list.at(-1)?.id;
    if (!s || !from || !s[side]) return;
    const { rows, more } = await fetchPage(id, side, from);
    setShelves((all) => {
      const map = new Map([...all[id].list, ...rows].map((m) => [m.id, m]));
      return { ...all, [id]: { ...all[id], [side]: more, list: [...map.values()].sort(byId) } };
    });
  }, [fetchPage]);

  /** Loads the part of a channel around one message, for search results, pins and replies. */
  const around = useCallback(async (id: number, message: number) => {
    if (shelf.current[id]?.list.some((m) => m.id === message)) return;
    const [before, after] = await Promise.all([fetchPage(id, "older", message + 1), fetchPage(id, "newer", message)]);
    setShelves((s) => ({ ...s, [id]: { list: [...before.rows, ...after.rows], older: before.more, newer: after.more } }));
  }, [fetchPage]);

  const post = useCallback((w: Omit<Waiting, "client_id" | "at">, file?: { blob: Blob; ext: string }) => {
    const id = crypto.randomUUID();
    if (file) files.current.set(id, file);
    setQueue([...queue.current, { ...w, client_id: id, at: Date.now() }]);
    void flush();
  }, [flush, setQueue]);
  const retry = useCallback((id: string) => { setQueue(queue.current.map((w) => (w.client_id === id ? { ...w, error: undefined } : w))); void flush(); }, [flush, setQueue]);
  const drop = useCallback((id: string) => setQueue(queue.current.filter((w) => w.client_id !== id)), [setQueue]);

  /** Any other change. Returns a sentence when the database said no. */
  const call = useCallback(async (name: string, args: Record<string, unknown>) => {
    const { data, error } = await db().rpc(name, args);
    void sync(); // after a refusal too: something here was out of date
    return { data, error: error ? (error.code?.startsWith("P0") ? error.message : "That didn't go through. Check your connection and try again.") : null };
  }, [sync]);

  const read = useCallback(async (channel: number, id: number) => {
    setUnread((u) => (u[channel] ? { ...u, [channel]: { ...u[channel], unread: 0, mentions: 0, last_read: Math.max(u[channel].last_read, id) } } : u));
    await db().rpc("chat_mark_read", { p_channel: channel, p_id: id });
    window.dispatchEvent(new Event("lod-chat-read"));
  }, []);

  return useMemo(() => ({ channels, shelves, unread, waiting, live, out, latest, more, around, post, retry, drop, call, read }),
    [channels, shelves, unread, waiting, live, out, latest, more, around, post, retry, drop, call, read]);
}
export type Chat = ReturnType<typeof useChat>;
