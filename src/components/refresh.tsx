"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Quietly reloads the page's data every so often, unless someone is typing or the tab is hidden. */
export function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => {
      const busy = document.activeElement?.matches("input, select, textarea");
      if (!document.hidden && !busy) router.refresh();
    }, seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return null;
}
