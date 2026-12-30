"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** While games are live, fetch new scores every minute, but only when someone is looking at the page. */
export function AutoRefresh() {
  const router = useRouter();
  useEffect(() => {
    const go = () => document.visibilityState === "visible" && router.refresh();
    const timer = setInterval(go, 60_000);
    document.addEventListener("visibilitychange", go);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", go); };
  }, [router]);
  return null;
}
