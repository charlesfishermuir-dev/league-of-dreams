import Link from "next/link";
import { fit } from "@/lib/fit";
import { loadHistory } from "@/lib/history";
import { fmtDay } from "@/lib/live";
import { excerpt, fmtNewsDate, NEWS_KINDS, type NewsPost } from "@/lib/news";
import { cap, list, word } from "@/lib/teams";
import { loadTrades, type Trade } from "@/lib/trades";
import c from "./news.module.css";
import { Sides } from "./sides";
import { TradeWire } from "./wire";

/** The newest post leads. With nothing posted, the season's biggest trade does. */
export async function News({ posts }: { posts: NewsPost[] }) {
  const h = await loadHistory();
  const year = (h.seasons.find((s) => s.is_current) ?? h.seasons.at(-1)!).year;
  const trades = await loadTrades(h, year), [lead, ...older] = posts;
  const biggest = trades.reduce<Trade | undefined>((a, b) => (!a || b.pieces > a.pieces ? b : a), undefined);
  return (
    <div className="wide">
      {lead ? (
        <section className={c.lead}>
          <Link href={`/news/${lead.slug}`}>
            <p>{NEWS_KINDS[lead.kind]}, {fmtNewsDate(lead.published_at)}</p>
            <h1 className="fit-box"><span className="big fit" style={fit(lead.title)}>{lead.title}</span></h1>
            <p className={c.intro}>{excerpt(lead.body, 320)}</p>
            <span className={c.read}>Read it</span>
          </Link>
        </section>
      ) : biggest && (
        <section>
          <div className={c.top}>
            <h1 className="big">{cap(word(biggest.pieces))} players and picks in one trade</h1>
            <p>The biggest trade of {year}, made {biggest.at && new Date(biggest.at).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "long", day: "numeric" })} between {list(biggest.sides.map((s) => s.team))}.</p>
          </div>
          <Sides trade={biggest} big />
        </section>
      )}
      {!lead && !biggest && <div className={c.pad}><h1 className={`big ${c.h2}`}>News</h1><p>Nothing yet. Posts from the commissioner and every trade will show up here.</p></div>}

      {older.length > 0 && (
        <section className={c.pad}>
          <h2 className={`big ${c.h2}`}>Earlier posts</h2>
          <ul className={c.posts}>
            {older.map((p) => (
              <li key={p.id}><Link href={`/news/${p.slug}`}>
                <span><span>{NEWS_KINDS[p.kind]}</span> <span>{fmtNewsDate(p.published_at)}</span></span>
                <span><strong className="big">{p.title}</strong><span>{excerpt(p.body, 180)}</span></span>
              </Link></li>
            ))}
          </ul>
        </section>
      )}

      {trades.length > 0 && (
        <section>
          <div className={c.pad}><h2 className={`big ${c.h2}`}>Every trade in {year}</h2><Link href="/news/trades" className={c.read}>See who won each one</Link></div>
          <TradeWire rows={trades.map((trade) => ({ trade, date: fmtDay(trade.at) }))} />
        </section>
      )}
    </div>
  );
}
