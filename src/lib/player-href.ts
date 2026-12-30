/** A player's page: /players/juan-soto-665742. Only the number matters, so a changed name never breaks a link. */
export const playerHref = (id: number, name: string) =>
  `/players/${name.normalize("NFKD").replace(/[^\w\s-]/g, "").trim().toLowerCase().replace(/[\s_]+/g, "-")}-${id}`;
export const playerId = (slug: string) => Number(/(?:^|-)(\d{1,7})$/.exec(slug)?.[1] ?? 0);
