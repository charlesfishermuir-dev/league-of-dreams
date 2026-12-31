"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Quietly reloads the page's data every so often, unless the tab is hidden or someone is filling in a form. Typing in a chat doesn't hold it up. */
export function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => {
      const at = document.activeElement, busy = at?.matches("input, select, textarea") && !at.closest("[data-chat]");
      if (!document.hidden && !busy) router.refresh();
    }, seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return null;
}
