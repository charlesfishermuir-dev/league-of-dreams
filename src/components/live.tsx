/* eslint-disable @next/next/no-img-element -- team logos come from Fantrax's image server */
import { fmtUpdated, type SyncStatus } from "@/lib/live";

export function TeamLogo({ url, name, size = 32 }: { url?: string | null; name: string; size?: number }) {
  if (!url) {
    return (
      <span
        className="inline-flex shrink-0 items-center justify-center rounded-md bg-navy-700 font-display text-xs font-bold"
        style={{ width: size, height: size }}
        aria-hidden
      >
        {name.slice(0, 2).toUpperCase()}
      </span>
    );
  }
  return <img src={url} alt="" width={size} height={size} className="shrink-0 rounded-md bg-navy-800 object-cover" style={{ width: size, height: size }} />;
}

/**
 * "Updated 3 min ago", with a warning when the last sync failed, or when games
 * are live but the scores haven't refreshed in a while (e.g. the scheduler stopped).
 */
export function UpdatedLine({ status, label = "Updated", live = false }: { status?: SyncStatus; label?: string; live?: boolean }) {
  if (!status) return <p className="text-xs text-mute">Not updated yet.</p>;
  const minutesOld = status.last_success ? (Date.now() - new Date(status.last_success).getTime()) / 60000 : Infinity;
  const stale = live && status.ok !== false && minutesOld > 30;
  return (
    <p className="text-xs text-mute">
      {label} {fmtUpdated(status.last_success)}
      {status.ok === false && (
        <span className="ml-2 rounded bg-red/20 px-1.5 py-0.5 text-red" title={status.message ?? ""}>
          ⚠ Updates are failing. Showing the last good data
        </span>
      )}
      {stale && (
        <span className="ml-2 rounded bg-gold/20 px-1.5 py-0.5 text-gold">⚠ Live scores may be behind</span>
      )}
    </p>
  );
}
