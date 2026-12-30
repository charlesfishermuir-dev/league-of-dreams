export type Piece = { kind: "text" | "link" | "mention"; text: string; href?: string; id?: number };

/**
 * A safe web address, or null. Only plain http and https: nothing that runs code, and no "user:password@" part,
 * which is used to make one site's address look like another's.
 */
export function safeLink(raw: string): URL | null {
  try {
    const u = new URL(raw);
    return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password && u.hostname.includes(".") ? u : null;
  } catch {
    return null;
  }
}

/** The address as people read it. It comes from the parsed address, so look-alike letters show up as the odd code they really are. */
const shown = (u: URL) => {
  const s = `${u.host.replace(/^www\./, "")}${u.pathname === "/" ? "" : u.pathname}${u.search}`;
  return s.length > 60 ? `${s.slice(0, 57)}...` : s;
};

/** Splits a message into words, links and names. The page prints each one as plain text, so code in a message can never run. */
export function pieces(body: string, people: { id: number; name: string }[]): Piece[] {
  const names = [...people].sort((a, b) => b.name.length - a.name.length).map((p) => p.name.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&"));
  const find = new RegExp(`(https?://[^\\s<>"]+)${names.length ? `|@(${names.join("|")})` : ""}`, "gi");
  const out: Piece[] = [];
  let at = 0;
  const text = (s: string) => { if (s) { const last = out.at(-1); if (last?.kind === "text") last.text += s; else out.push({ kind: "text", text: s }); } };
  for (const m of body.matchAll(find)) {
    text(body.slice(at, m.index));
    at = m.index + m[0].length;
    if (m[1]) {
      const tail = m[1].match(/[.,!?;:'")\]]+$/)?.[0] ?? "", u = safeLink(m[1].slice(0, m[1].length - tail.length));
      if (u) { out.push({ kind: "link", text: shown(u), href: u.href }); text(tail); } else text(m[0]);
    } else {
      const who = people.find((p) => p.name.toLowerCase() === m[2].toLowerCase())!;
      out.push({ kind: "mention", text: `@${who.name}`, id: who.id });
    }
  }
  text(body.slice(at));
  return out;
}

/** The moving picture behind a Giphy or Tenor link. "ask" means only Tenor knows, so our server has to look it up. */
export function gif(href: string): { src: string } | { ask: string } | null {
  const u = safeLink(href);
  if (!u || u.protocol !== "https:") return null;
  const host = u.hostname.replace(/^www\./, "");
  if (/^(media\d*|i)\.giphy\.com$/.test(host)) {
    const id = u.pathname.match(/^\/media\/(?:v1\.[\w.-]+\/)?([A-Za-z0-9]+)\//)?.[1] ?? u.pathname.match(/^\/([A-Za-z0-9]+)\.(?:gif|webp)$/)?.[1];
    return id ? { src: `https://i.giphy.com/${id}.webp` } : null;
  }
  if (host === "giphy.com") {
    const id = u.pathname.match(/^\/gifs\/(?:.*-)?([A-Za-z0-9]+)\/?$/)?.[1];
    return id ? { src: `https://i.giphy.com/${id}.webp` } : null;
  }
  if (/^(media\d*|c)\.tenor\.com$/.test(host) && /\.(gif|webp)$/.test(u.pathname)) return { src: u.origin + u.pathname };
  if (host === "tenor.com" && /^\/(?:[a-z]{2}(?:-[A-Z]{2})?\/)?(view\/[\w%.-]+|[A-Za-z0-9]+\.gif)\/?$/.test(u.pathname)) return { ask: u.origin + u.pathname };
  return null;
}

/** Only an emoji or three, with nothing else: shown large. */
export const isJumbo = (body: string) => /^(?:\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic})*\s*){1,3}$/u.test(body);
