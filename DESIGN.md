# League of Dreams design rules

The look is **Broadcast**: a sports TV channel for twelve teams. Picked December 2026. The logo is the league's original badge (`public/league-badge.png`), kept by the commissioner's choice. Don't redraw or replace it.

## Ideas that lead every page
1. **Team color and team logo are the pictures.** Solid blocks of team color, edge to edge. Take colors from `src/lib/teams.ts`, never from a new guess.
2. **One big thing first.** Every page opens with its most important fact at the largest size, not with the page's name.
3. **Different content, different shape.** Bars for teams, split bars for matchups, boards for drafts, tables for stats. Never a grid of identical cards.
4. **Championships are years on flags**, slanted, in team colors. Never an emoji, never a bare count alone.
5. **The reigning champion is worked out from the data** (`leagueView().champion`). Nothing about a season is typed in by hand.

## Type
- Headlines, names, scores: Barlow Condensed 800 italic, capitals, tight lines (`font-display`; class `.big`).
- Everything else: Barlow 500 and 700. Never below 13px. Numbers in columns use `.num`.
- Never split or cut off a word in a name. Use `fit()` from `src/lib/fit.ts`, which sizes a name by its widest word.
- Sentence case for labels and text. No small label above a heading.

## Color
- Ground `ink` #111316. Panels `navy-900` and `navy-800` (kept old names, now neutral greys). White panels for key figures.
- `red` is for live games and links only. `gold` is for titles only.
- Text on a team color always uses that team's `ink`.

## Shape
- Slanted cuts (about 8 degrees) join a picture to a color block. Square corners.
- No gradients, glows, blur, glass, drop shadows, rounded cards, emoji or generic icons.

## Words
- Plain and specific. Facts come from our data. No taglines, no filler, no invented quotes.
- Say "championship", "playoffs", "last place". Say what happened, with the year.

## Players
- Any player name on the site links to `playerHref(id, name)`. Stats come from MLB (`src/lib/mlb.ts`) and Baseball Savant (`src/lib/savant-data.ts`) and are never saved.
- A player wears the color of the team that owns him, neutral grey when nobody does. Photos: MLB when it has them, otherwise Fantrax, otherwise his position in big type.

## Phones first
- Works at 360, 375 and 390px with no sideways page scroll. Tap targets at least 44px. Nothing important hidden on a phone.
- The 3D trophy loads only when someone scrolls near it.
- Motion is short and stops under reduced-motion.

## Managers' pages
- The page opens with what needs doing ("2 spots to fix") and a button that does it. White tags are for warnings about starters only.
- Tap a row and a sheet slides up with every legal move. A move shows at once, saves by itself, says what it did and can be undone. If the database refuses it, everything goes back and its reason is shown.
- The moving rules live in `src/lib/lineup.ts`, tested by `node --test tests/lineup.test.ts`. The database has the last word.

## Matchups
- `/schedule/12/kame` is one matchup player by player. Left and right always match the scoreboard above: away left, home right. Slots sit in the middle, days are tabs, and it opens on today while the week is live.
- The official score always wins. If the players' numbers don't add up to it, the page says so.
- 2026 lineups come from `data/lineups_2026.json` (`scripts/season_lineups.py`). From 2027 they come from the database.
- `/scores` is every MLB game with our players in it, in their teams' colors.
- Pickups, Trades, Keepers and the Draft room list players the same way: the chip in front is the button for the whole row, and it takes the team's color when he's chosen. Whatever is being put together (an offer, a keeper list) stays in a white bar at the bottom with its button.
- If a move would overfill the roster, the page asks who goes before it can be sent.

## Commissioner pages
- They wear a white band instead of a team's color. The title says what needs doing ("2 trades to approve"), then a checklist with the open jobs first.
- One white button per job. Anything that can't be taken back sits behind a link that opens it, says what will be lost, and needs a typed word.
- Words are for someone who never sees code: no script names, no commands. If only Claude can do it, the page says "Ask Claude".
- Long writing (news, rules) uses the `Writer` box: buttons for headings, bold, lists and links, and a Preview. Never ask anyone to learn the symbols.
- Harmless removals (an award, a fix) need a second tap at most. Offer the way back on the same row: Undo, Go back to this.
- Ask for a value the way a person says it ("Lost in the semifinals", not a code word), and show what the site says now beside it.
