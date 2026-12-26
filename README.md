# maxdash

OSRS group max race tracker. Hourly GitHub Action scrapes the OSRS Hiscores for a list of RSNs and commits JSON snapshots into `data/`. A Vite + React dashboard, deployed to GitHub Pages, visualizes the race.

## Layout

- `scraper/` — Node TS script that fetches Hiscores + RuneProfile and appends snapshots.
- `data/` — committed snapshot store. `players.json` (RSN list), `index.json` (latest meta), `<rsn>.json` (per-player rolling history), `ca/<rsn>.json` (per-player Combat Achievements), `activities/<rsn>.json` (per-player boss kill counts and other Hiscores activities), `clog/<rsn>.json` (per-player collection log), `combat-achievements.csv` (static task completion rates).
- `dashboard/` — Vite + React + TS dashboard (Recharts).
- `.github/workflows/` — hourly snapshot cron + Pages deploy.

## Local

```sh
npm install
npm run snapshot   # one fetch cycle, writes data/*.json
npm run dev        # dashboard at http://localhost:5173/maxdash/
```

## Historical backfill

`npm run snapshot` only records data from the moment we first see a player. To
seed older history we pull from two third-party trackers and merge their
datapoints into our `data/<rsn>.json` files:

- **Wise Old Man** (`/v2/players/:rsn/snapshots`) — primary. We `POST /players/:rsn`
  first so WOM imports any available CML history before we read snapshots.
- **TempleOSRS** (`/api/player_datapoints.php`) — supplemental. Walked backwards
  in ~1-year pages (capped at 20 by default).

Datapoints from all sources are deduped by minute-precision timestamp;
existing live snapshots always win on conflict, so re-running is idempotent.

```sh
npm run backfill                          # all players in data/players.json
npm run backfill -- --player Insomnolennt # one player only
npm run backfill -- --temple-pages 5      # shallower Temple walk
npm run backfill -- --skip-temple         # WOM only
```

The hourly snapshot job also runs a one-shot backfill the first time it sees
a brand-new RSN, so adding a player to `data/players.json` is enough.

## Lumby Wrapped

From Christmas Eve to New Year's Day (viewer's local time) the dashboard gains a
**Lumby Wrapped** tab: a Spotify Wrapped style, animated year in review for each
tracked player (XP and levels gained, top skills, busiest month, streaks, new
99s, Combat Achievements, and how they stacked up against the group). The player
picker lists everyone in `data/players.json`, regardless of the account-type and
inactive filters. Outside that window the tab and its routes are not rendered.

Background music is "A Festive Party", streamed from the OSRS Wiki.

## Combat Achievements

Each snapshot cycle also pulls Combat Achievements from RuneProfile:

- `GET /v1/accounts/:rsn/combat-achievements` — per-tier completion counts.
- `GET /v1/accounts/:rsn/combat-achievements/tasks` — every task plus the
  player's points total and reward tier reached.

Results land in `data/ca/<rsn>.json` (latest task list, tier summary and a
deduped `history` of points over time). The file is only rewritten when
something actually changed, so idle hours add no commit noise. A summary is
mirrored onto each `index.json` player entry so the dashboard's account picker
knows who has data without downloading every task list.

Players who have never uploaded a RuneProfile profile come back `404`; they're
recorded with `status: "unlinked"` and the dashboard prompts them to install the
plugin via the [RuneProfile guide](https://runeprofile.com/info/guide) instead
of rendering an empty board.

```sh
npm run ca                      # refresh CA data only (all players)
npm run ca -- --player "Rsn"    # one player
```

### Task completion rates

The RuneProfile API doesn't expose how many players have completed each task,
which is what the dashboard uses to order the "easiest path" to-do list. That
data lives on the [OSRS Wiki](https://oldschool.runescape.wiki/w/Combat_Achievements/All_tasks).
`npm run ca:completion` scrapes the wiki's task table into
`data/combat-achievements.csv` and compiles it into
`dashboard/src/data/caCompletion.ts`:

```sh
npm run ca:completion
```

You can also run it from GitHub without a local checkout: trigger the
**ca-completion** workflow (Actions → ca-completion → Run workflow), which scrapes
the wiki and commits the refreshed CSV and generated table back to the repo.

Pass `--no-scrape` (e.g. `npm run ca:completion -- --no-scrape`) to recompile the
existing CSV without hitting the wiki. When RuneProfile reports a task that isn't
in the CSV, the dashboard shows a warning banner naming the missing tasks and
ranks them last (0.1% below the lowest known rate, same as tasks the wiki reports
as `N/A`) — that's the cue to re-run the script.

### To-do list views

The tab's to-do list has two modes (remembered per browser):

- **Flat** — every outstanding task easiest-first, with a reward-tier goal row
  spliced in where the running points total crosses each threshold.
- **Smart grouping** — the same plan pivoted into collapsible
  reward tier → monster → task blocks. Tier blocks run in unlock order,
  monsters within a block are ordered by their hardest task in that block
  (least-hard first), and tasks within a monster run easiest-first.

## Bossing and the collection log

### Where the data comes from

| Data | Source | Who it covers |
| --- | --- | --- |
| Boss kill counts, clue scrolls, minigame scores, Collections Logged | OSRS Hiscores `activities` (the same response the XP snapshot already fetches) | Everyone |
| Collection log, item by item | RuneProfile `GET /v1/accounts/:rsn/collection-log` | Players running the RuneProfile plugin |

The Hiscores are the best source for kill counts: they're official, need no
plugin, and cost no extra request. Their one blind spot is that a boss is only
listed once the player passes its ranking threshold, so a missing kill count
means "unknown", never zero. For the collection log the Hiscores only publish
the number of slots filled, so the item-level log has to come from a plugin;
RuneProfile is used because the Combat Achievements already depend on it.

### Storage

- `data/activities/<rsn>.json` holds the latest score per activity plus a
  `history` in which each point lists only the scores that changed (the first
  point is the full baseline). Scores are keyed by name because new bosses are
  inserted mid-list.
- `data/clog/<rsn>.json` holds the latest log plus a `history` of the obtained
  count; each point after the baseline names the item ids that were newly
  logged. Unlinked players are recorded with `status: "unlinked"`, exactly like
  Combat Achievements.

Both files are only rewritten when something changed, and a summary of each is
mirrored onto the player's `index.json` entry.

```sh
npm run clog                      # refresh collection logs only (all players)
npm run clog -- --player "Rsn"    # one player
```

### Bossing tab

- **Active grinds** looks at the last 14 days of kill-count history. A boss
  killed on 3 or more separate days is a grind; fewer is a visit. Days are used
  rather than kills because kills aren't comparable between bosses. The first
  time a boss appears on the Hiscores is never counted as kills gained.
- **Boss kill counts** and **Clues, minigames and more** compare lifetime
  scores across the group, with gains over the selected range in green.

History starts at the first snapshot after this was deployed, so grinds need a
few days of data before they show up.

### Collection Log tab

Shows slots filled overall and per tab, newly logged slots, every page with its
items, and a **dry-meter**: for each missing boss unique, kills divided by the
drop rate and the odds of still having nothing. Drops already logged far ahead
of the odds are listed as **Spooned**.

Drop rates live in `dashboard/src/data/dropRates.ts`, a hand-maintained table
of off-task OSRS Wiki rates. It only covers bosses with a fixed per-kill
chance; raids, Nex, the Nightmare and other bosses whose odds scale with points
or contribution are left out because kill count alone doesn't describe them.
Add a boss by adding an entry there; names must match the Hiscores activity
and the collection log item.

## Notes

- Per-skill cap: **13,034,431 XP / level 99**.
- All-99 total level: **2,277** (23 × 99).
- Race baseline = first snapshot (no historical backfill).
- Combat Achievement reward tiers unlock on **points**, not on finishing the
  matching task tier: Easy 41, Medium 161, Hard 419, Elite 1075, Master 1940,
  Grandmaster 2672. A task is worth its tier id in points (Easy = 1 … GM = 6).
