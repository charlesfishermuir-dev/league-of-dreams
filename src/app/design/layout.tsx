import type { Metadata } from "next";
import "./design.css";

// Phase 2 only: three looks to compare. This folder is removed once one is picked.
export const metadata: Metadata = { title: "Design options", robots: { index: false, follow: false } };

export default function DesignLayout({ children }: { children: React.ReactNode }) {
  return <div className="design-root">{children}</div>;
}
