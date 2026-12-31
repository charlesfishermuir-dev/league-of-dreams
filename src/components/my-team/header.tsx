import Image from "next/image";
import Link from "next/link";
import { paint, teamLook } from "@/lib/teams";
import { fit } from "@/lib/fit";
import c from "./header.module.css";
import { TeamTabs } from "./tabs";

/** The top of every manager's page: whose team it is, and the way to the other pages. */
export function TeamHeader({ name, slug, keepers, admin, trial, signOut }: { name: string; slug: string; keepers: boolean; admin: boolean; trial: boolean; signOut: () => Promise<void> }) {
  const look = teamLook(slug);
  return (
    <div className="wide" style={paint(look)}>
      <div className={c.team}>
        {look.logo && <Image src={look.logo} alt="" width={200} height={200} sizes="100px" />}
        <p className="fit-box"><strong className="big fit" style={fit(name)}>{name}</strong></p>
        <form action={signOut}><button>Sign out</button></form>
      </div>
      <TeamTabs items={[
        { href: "/my-team", label: "Lineup" }, { href: "/my-team/matchup", label: "Matchup" }, { href: "/pickups", label: "Pickups" }, { href: "/trades", label: "Trades" },
        ...(keepers ? [{ href: "/keepers", label: "Keepers" }] : []), { href: "/draft-room", label: "Draft room" },
        ...(admin ? [{ href: "/admin/league", label: "Commissioner" }] : []),
      ]} />
      {trial && <p className={c.trial}><b>Practice mode.</b> Nothing here counts yet. Fantrax is still the real league. <Link href="/guide">How it all works</Link></p>}
    </div>
  );
}
