"use client";

import { useFormStatus } from "react-dom";

/** A form's button. It can't be pressed twice while the first press is still working. */
export function Go({ children, className, name, value }: { children: React.ReactNode; className: string; name?: string; value?: string }) {
  const { pending, data } = useFormStatus();
  const mine = pending && (!name || data?.get(name) === value);
  return <button className={className} name={name} value={value} disabled={pending}>{mine ? "Working" : children}</button>;
}
