/**
 * A fetch that gives up, so a silent database can't leave a page spinning. Reading is tried a second time. Saving never is: the first
 * try may have gone through.
 */
export const patient = (extra: RequestInit = {}, read = 6_000, save = 20_000): typeof fetch => async (input, init) => {
  const saving = (init?.method ?? "GET") !== "GET" && init?.method !== "HEAD";
  const go = () => fetch(input, { ...init, ...extra, signal: AbortSignal.any([AbortSignal.timeout(saving ? save : read), ...(init?.signal ? [init.signal] : [])]) });
  if (saving) return go();
  try {
    const r = await go();
    return r.status === 502 || r.status === 503 || r.status === 504 ? go() : r;
  } catch (e) {
    if (init?.signal?.aborted) throw e;
    return go();
  }
};
