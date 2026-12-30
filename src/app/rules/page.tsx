import type { Metadata } from "next";
import { Markdown } from "@/components/markdown";
import { RulesReader } from "@/components/rules/reader";
import c from "@/components/rules/rules.module.css";
import { loadHistory } from "@/lib/history";
import { loadConfig } from "@/lib/league";
import { loadRules, setupRules, splitRules } from "@/lib/rules";
import settings from "../../../data/league_settings.json";

export const metadata: Metadata = { title: "Rules", description: "How the League of Dreams works: rosters, keepers, trades, playoffs and the draft lottery." };
export const revalidate = 60;

export default async function RulesPage() {
  const [h, config, written] = await Promise.all([loadHistory(), loadConfig(), loadRules()]);
  const season = h.seasons.find((s) => s.is_current) ?? h.seasons.at(-1)!;
  const setup = setupRules(config, season.categories, season.num_teams), taken = new Set(setup.map((r) => r.id));
  const own = splitRules(written?.body ?? "").map((r) => (taken.has(r.id) ? { ...r, id: `${r.id}-rules` } : r));
  const sections = [...setup, ...own].map((r) => ({ id: r.id, group: r.group, title: r.title, text: r.body.replace(/[*_`|#]/g, " "), node: <Markdown paper>{r.body}</Markdown> }));
  const facts: [number, string][] = [
    [season.num_teams, "teams in the league"], [season.categories.length, "categories every week"],
    [config?.max_keepers ?? settings.keepers.max, "players you can keep"], [settings.playoffs.teams, "teams make the playoffs"],
  ];
  return (
    <div className="wide">
      <RulesReader sections={sections}>
        <h1 className="sr-only">Rules</h1>
        <ul className={c.facts}>{facts.map(([n, what]) => <li key={what}><b className="big">{n}</b>{what}</li>)}</ul>
      </RulesReader>
      {written && <p className="px-4 py-6 text-mute sm:px-11">Written rules last updated {new Date(written.created_at).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "long", day: "numeric", year: "numeric" })}. League setup comes from the settings this site runs on.</p>}
    </div>
  );
}
