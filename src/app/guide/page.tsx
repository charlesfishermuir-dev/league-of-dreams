import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import c from "@/components/guide/guide.module.css";
import { fmtTime, loadConfig, loadFranchises } from "@/lib/league";
import { supabase } from "@/lib/supabase";
import { paint, teamLook, word } from "@/lib/teams";
import s from "../../../data/league_settings.json";

export const metadata: Metadata = { title: "Managers' guide", description: "How to run your League of Dreams team: signing in, lineups, pickups, trades, keepers, the draft and the chat." };
export const revalidate = 60;

type Part = { id: string; title: string; go?: [href: string, label: string]; body: React.ReactNode };

/** For managers, mostly on a phone. Limits and dates come from the settings the league runs on. Button names match the pages they're on. */
export default async function Guide() {
  const [config, teams] = await Promise.all([loadConfig(), loadFranchises(supabase)]);
  const roster = config?.max_roster ?? s.roster.max_players, injured = config?.max_injured ?? s.roster.max_injured;
  const pickups = config?.max_weekly_claims ?? s.claims.max_per_week, keep = config?.max_keepers ?? s.keepers.max, trial = !!config && !config.live;

  const parts: Part[] = [
    { id: "sign-in", title: "Sign in", go: ["/login", "Sign in"], body: <>
      <ol>
        <li>Open the sign-in page and type the email address the commissioner has for you. There&apos;s no password.</li>
        <li>Press <b>Email me a way in</b>.</li>
        <li>Open the email and tap the link. If the email shows a code, you can type that on the sign-in page instead.</li>
      </ol>
      <p>The email comes from the league&apos;s Gmail and may land in spam. It works once, for an hour. If it runs out, ask for another.</p>
    </> },
    { id: "phone", title: "Put it on your phone", body: <>
      <p>There&apos;s no app to download. Add the site to your home screen and it opens full screen from its own icon. It works the same on a tablet.</p>
      <p><b>iPhone or iPad</b></p>
      <ol>
        <li>Open this site in Safari.</li>
        <li>Tap the Share button, the square with an arrow pointing up. If you don&apos;t see it, tap the three dots first.</li>
        <li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li>
        <li>Open it from the new icon and sign in there. Type the code from the email instead of tapping the link, because the link opens Safari.</li>
      </ol>
      <p><b>Android</b></p>
      <ol>
        <li>Open this site in Chrome and tap the three dots at the top right.</li>
        <li>Choose <b>Add to Home screen</b> and follow what it says. If it offers <b>Install</b>, pick that.</li>
      </ol>
    </> },
    { id: "lineup", title: "Set your lineup", go: ["/my-team", "My lineup"], body: <>
      <p>Open <b>My Team</b>. The top of the page says whether anything needs fixing.</p>
      <ul>
        <li>Tap a player to see everywhere he can go, then tap where you want him. It saves right away.</li>
        <li>You start {s.roster.max_active} players. A lineup stays in place until you change it, and you can set other days with the row of dates. Nobody else sees a lineup until its day comes.</li>
        <li>A player locks {s.lineups.lock_minutes_before_game === 1 ? "one minute" : `${s.lineups.lock_minutes_before_game} minutes`} before his game. Until then you can still move him, even if other games are on.</li>
        <li>Up to {injured} players on a major-league injured list can sit in IL spots without counting toward your {roster}. When one comes off that list, move him out. If you don&apos;t by the next day, you can&apos;t make pickups or trades until you do.</li>
      </ul>
      <p>During games, the top of My Team shows which of your players are at bat, on deck or pitching. If you have MLB.TV, turn on the watch buttons there. On a computer, <b>Follow my players</b> opens MLB.TV in a second window that moves to each starter&apos;s game.</p>
      <p>You need {s.scoring.min_at_bats} at-bats and {s.scoring.min_innings} innings in every matchup. <Link href="/rules#minimums">What happens if you fall short</Link></p>
    </> },
    { id: "pickups", title: "Pick up a player", go: ["/pickups", "Pickups"], body: <>
      <p>First come, first served, with no waivers. You get {pickups} a week, and the count starts over on {s.claims.week_starts}.</p>
      <ul>
        <li>Search by name, or pick a position and what to sort by. Tap <b>Add</b> beside the player you want.</li>
        <li>If your roster is full, the page asks who to drop before anything happens.</li>
        <li>If his game has already started, he joins you the next day.</li>
      </ul>
      <p>For ideas, <Link href="/players/savant?free=1">Baseball Savant numbers</Link> lists players nobody owns who have hit or pitched better than their stats show. On Pickups, sort by <b>Expected stats</b>.</p>
    </> },
    { id: "trades", title: "Make a trade", go: ["/trades", "Trades"], body: <>
      <ol>
        <li>Choose the other team, then tap the players and draft picks each side gives up.</li>
        <li>Press <b>Send offer</b>. You can take it back any time before the commissioner decides.</li>
        <li>If they say yes, it goes to the commissioner, who approves every trade. Nobody moves until then.</li>
      </ol>
      <p>Until they say yes, the site shows the offer only to your two teams. The commissioner doesn&apos;t see it.</p>
      <p>The <b>trade block</b> on that page shows who other teams would trade and what they&apos;re looking for. Put your own players on it there. Only managers see it.</p>
      <p>Offers made to you are at the top of the same page. The site doesn&apos;t send alerts yet, so tell the other manager when you make one.{config?.trade_deadline && <> The trade deadline is {fmtTime(config.trade_deadline)}.</>}</p>
      <p>Once a trade goes through, the <Link href="/news/trades">trade report card</Link> keeps score of who&apos;s getting more out of it.</p>
    </> },
    { id: "keepers", title: "Choose your keepers", go: config?.keepers_final ? undefined : ["/keepers", "Keepers"], body: <>
      {trial && <p className={c.wait}><b>Wait for the commissioner before saving your real list.</b> Lists saved during practice get erased.</p>}
      <p>You can keep up to {keep} players. Everyone else goes back in the draft pool.</p>
      <ul>
        <li>Tap the players you&apos;re keeping, then save. Nothing counts until you save it.</li>
        <li>You can change your list until {config?.keeper_deadline ? <>the deadline, <b>{fmtTime(config.keeper_deadline)}</b></> : "the deadline"}. Until every list is final, the site shows yours to nobody else, the commissioner included.</li>
      </ul>
    </> },
    { id: "draft", title: "Draft", go: ["/draft-room", "Draft room"], body: <>
      <p>There are {word(s.draft.rounds)} rounds, in the same order every round. You have {s.draft.hours_per_pick} hours for each pick, and the clock stops from 10 pm to 7 am Central.</p>
      <ul>
        <li>When you&apos;re on the clock, tap <b>Draft</b> beside your player.</li>
        <li><b>If you miss your time, the next team is up.</b> You keep your pick and can still make it at any time during the draft. Nobody is ever picked for you.</li>
        <li>Your queue is a private list to help you plan. It never makes a pick.</li>
      </ul>
    </> },
    { id: "chat", title: "Talk to the league", go: ["/chat", "Chat"], body: <>
      <p>Only managers can read the chat. A number beside <b>Menu</b> or <b>Chat</b> means there&apos;s something you haven&apos;t read.</p>
      <ul>
        <li>There are channels for the whole league, and every weekly matchup has its own.</li>
        <li>You can send pictures and post polls.</li>
        <li>Finished trades and pickups {trial ? "will post themselves in #moves once the league moves here" : "post themselves in #moves"}.</li>
      </ul>
    </> },
  ];

  return (
    <div className="wide">
      <div className={c.top}>
        <h1 className="big">Run your team from here</h1>
        <p>{trial ? <><b>It&apos;s practice for now.</b> Try anything you like. Fantrax is still the real league until the commissioner makes the switch, and then practice moves are erased.</> : "Lineups, pickups, trades, keepers, the draft and the chat are all on this site. It works the same on a phone."}</p>
      </div>
      <ul className={c.teams}>
        {teams.map((t) => { const l = teamLook(t.slug); return <li key={t.id} style={paint(l)}><Link href={`/teams/${t.slug}`} aria-label={t.name}>{l.logo ? <Image src={l.logo} alt="" width={200} height={200} sizes="(max-width: 760px) 17vw, 9vw" /> : <b>{t.name}</b>}</Link></li>; })}
      </ul>
      <div className={c.page}>
        <nav className={c.list} aria-label="In this guide"><ul>{parts.map((p) => <li key={p.id}><a href={`#${p.id}`}>{p.title}</a></li>)}</ul></nav>
        <div className={c.body}>
          {parts.map((p) => (
            <section key={p.id} id={p.id}>
              <h2 className="big">{p.title}</h2>
              {p.body}
              {p.go && <Link href={p.go[0]} prefetch={false} className={c.go}>{p.go[1]}</Link>}
            </section>
          ))}
          <section>
            <h2 className="big">Stuck?</h2>
            <p>Every league rule is on the <Link href="/rules">Rules page</Link>. For anything else, ask the commissioner.</p>
          </section>
        </div>
      </div>
    </div>
  );
}
