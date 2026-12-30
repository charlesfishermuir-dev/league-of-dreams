import Link from "next/link";

/** A full-width message for when there is no page to show. */
export function DeadEnd({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="wide">
      <section className="bg-white px-4 pb-14 pt-16 text-[#111316] sm:px-11 sm:pb-20 sm:pt-24">
        <h1 className="big text-[clamp(56px,12vw,170px)]">{title}</h1>
        <p className="mt-6 max-w-[34em] text-xl">{children}</p>
        <p className="mt-8 flex flex-wrap items-center gap-x-8 gap-y-4 text-lg font-bold">
          {action}
          <Link href="/" className="py-3 underline decoration-2 underline-offset-4">Home</Link>
          <Link href="/standings" className="py-3 underline decoration-2 underline-offset-4">Standings</Link>
          <Link href="/teams" className="py-3 underline decoration-2 underline-offset-4">Teams</Link>
        </p>
      </section>
    </div>
  );
}
