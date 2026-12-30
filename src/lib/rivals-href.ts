/** The address for two managers, the same whichever order they're given in. */
export const rivalHref = (a: string, b: string) => `/rivals/${[a, b].sort().join("-vs-")}`;
