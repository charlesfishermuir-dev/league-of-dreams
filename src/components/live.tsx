/* eslint-disable @next/next/no-img-element -- team logos come from Fantrax's image server */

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
