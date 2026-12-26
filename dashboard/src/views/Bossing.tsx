import { useEffect, useMemo } from "react";
import { formatDistanceToNowStrict } from "date-fns";
import {
  filterPlayers,
  RANGE_OPTIONS,
  useData,
  useJsonFiles,
  type ActivitiesFile,
  type IndexEntry,
} from "../store";
import { colorFor } from "../skills";
import { useUI } from "../App";
import { AccountBadge } from "../components/AccountBadge";
import { PlayerImage } from "../components/PlayerImage";
import {
  detectGrinds,
  gainsSince,
  GRIND_MIN_DAYS,
  GRIND_WINDOW_DAYS,
  isBoss,
  totalBossKc,
  type ActivityGain,
  type Grind,
} from "../bossing";

/** Most bosses listed per player in the grind panel. */
const MAX_GRINDS_SHOWN = 3;

interface PlayerKc {
  player: IndexEntry;
  file: ActivitiesFile | undefined;
  grinds: Grind[];
  gains: Map<string, ActivityGain>;
}

function ScoreTable({
  title,
  blurb,
  label,
  names,
  rows,
  rangeLabel,
  totals,
}: {
  title: string;
  blurb: string;
  label: string;
  names: string[];
  rows: PlayerKc[];
  rangeLabel: string;
  totals?: boolean;
}) {
  return (
    <div className="panel">
      <h2>{title}</h2>
      <p className="kc-blurb">{blurb}</p>
      {names.length === 0 ? (
        <div className="empty">Nothing on the Hiscores for these players yet.</div>
      ) : (
        <div className="ca-scroll">
          <table className="kc-table">
            <thead>
              <tr>
                <th>{label}</th>
                {rows.map((r) => (
                  <th key={r.player.rsn} className="num">
                    <span
                      className="swatch"
                      style={{ background: colorFor(r.player.rsn), color: colorFor(r.player.rsn) }}
                    />
                    {r.player.rsn}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {totals && (
                <tr className="kc-total">
                  <td>All bosses</td>
                  {rows.map((r) => {
                    let gained = 0;
                    for (const [name, g] of r.gains) if (isBoss(name)) gained += g.gained;
                    return (
                      <td key={r.player.rsn} className="num">
                        {totalBossKc(r.file?.scores ?? {}).toLocaleString()}
                        {gained > 0 && (
                          <span className="kc-gain" title={`Gained in the last ${rangeLabel}`}>
                            +{gained.toLocaleString()}
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              )}
              {names.map((name) => {
                const best = Math.max(...rows.map((r) => r.file?.scores[name] ?? 0));
                return (
                  <tr key={name}>
                    <td>{name}</td>
                    {rows.map((r) => {
                      const score = r.file?.scores[name];
                      const gained = r.gains.get(name)?.gained ?? 0;
                      return (
                        <td
                          key={r.player.rsn}
                          className={"num" + (score !== undefined && score === best ? " kc-best" : "")}
                        >
                          {score === undefined ? <span className="ca-dim">—</span> : score.toLocaleString()}
                          {gained > 0 && (
                            <span className="kc-gain" title={`Gained in the last ${rangeLabel}`}>
                              +{gained.toLocaleString()}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function Bossing() {
  const { index } = useData();
  const range = useUI((s) => s.range);
  const typeFilter = useUI((s) => s.typeFilter);
  const hideInactive = useUI((s) => s.hideInactive);
  const files = useJsonFiles((s) => s.files);
  const loadFile = useJsonFiles((s) => s.loadFile);

  const players = useMemo(
    () => (index ? filterPlayers(index.players, typeFilter, hideInactive) : []),
    [index, typeFilter, hideInactive],
  );

  useEffect(() => {
    for (const p of players) {
      if (p.activities) void loadFile(p.activities.file);
    }
  }, [players, loadFile]);

  const rangeOpt = RANGE_OPTIONS.find((r) => r.key === range)!;

  const rows: PlayerKc[] = useMemo(() => {
    const since = rangeOpt.ms ? Date.now() - rangeOpt.ms : -Infinity;
    return players
      .map((player) => {
        const file = player.activities
          ? (files[player.activities.file] as ActivitiesFile | undefined)
          : undefined;
        return { player, file, grinds: detectGrinds(file), gains: gainsSince(file, since) };
      })
      .sort((a, b) => totalBossKc(b.file?.scores ?? {}) - totalBossKc(a.file?.scores ?? {}));
  }, [players, files, rangeOpt]);

  const { bosses, others } = useMemo(() => {
    const totals = new Map<string, number>();
    for (const r of rows) {
      for (const [name, score] of Object.entries(r.file?.scores ?? {})) {
        totals.set(name, (totals.get(name) ?? 0) + score);
      }
    }
    const names = [...totals.keys()];
    return {
      bosses: names.filter(isBoss).sort((a, b) => totals.get(b)! - totals.get(a)!),
      others: names.filter((n) => !isBoss(n)).sort((a, b) => a.localeCompare(b)),
    };
  }, [rows]);

  if (!index) return null;

  const tracked = rows.some((r) => r.file);
  const anyGrind = rows.some((r) => r.grinds.length > 0);

  return (
    <>
      <div className="panel">
        <h2>Active grinds</h2>
        <p className="kc-blurb">
          Bosses each player has been killing over the last {GRIND_WINDOW_DAYS} days,
          from hourly Hiscores kill counts. Coming back to the same boss on{" "}
          {GRIND_MIN_DAYS}+ separate days makes it a grind; anything less is a visit.
        </p>
        {!tracked ? (
          <div className="empty">
            No kill counts captured yet. They'll appear after the next hourly snapshot run.
          </div>
        ) : !anyGrind ? (
          <div className="empty">
            No boss kills seen in the last {GRIND_WINDOW_DAYS} days. Grinds show up once a
            player's kill count moves between two snapshots.
          </div>
        ) : (
          <div className="grind-grid">
            {rows
              .filter((r) => r.grinds.length > 0)
              .map((r) => (
                <div key={r.player.rsn} className="grind-card">
                  <div className="grind-who">
                    <PlayerImage rsn={r.player.rsn} size={36} />
                    <strong style={{ color: colorFor(r.player.rsn) }}>{r.player.rsn}</strong>
                    <AccountBadge type={r.player.type} size={14} />
                  </div>
                  {r.grinds.slice(0, MAX_GRINDS_SHOWN).map((g) => (
                    <div key={g.boss} className="grind-row">
                      <div>
                        <span className={"grind-tag" + (g.grinding ? " on" : "")}>
                          {g.grinding ? "Grinding" : "Visiting"}
                        </span>{" "}
                        <strong>{g.boss}</strong>
                      </div>
                      <div className="ca-dim">
                        +{g.gained.toLocaleString()} kc over {g.activeDays} day
                        {g.activeDays === 1 ? "" : "s"} · now {g.kc.toLocaleString()} · last{" "}
                        {formatDistanceToNowStrict(g.lastMs, { addSuffix: true })}
                      </div>
                    </div>
                  ))}
                  {r.grinds.length > MAX_GRINDS_SHOWN && (
                    <div className="ca-dim">
                      +{r.grinds.length - MAX_GRINDS_SHOWN} more boss
                      {r.grinds.length - MAX_GRINDS_SHOWN === 1 ? "" : "es"}
                    </div>
                  )}
                </div>
              ))}
          </div>
        )}
      </div>

      {tracked && (
        <>
          <ScoreTable
            title="Boss kill counts"
            blurb={`Lifetime kill counts from the Hiscores, most-killed boss first. Green is what was gained in the selected range (${rangeOpt.label}); a dash means the player isn't ranked for that boss yet, not that they have zero kills.`}
            label="Boss"
            names={bosses}
            rows={rows}
            rangeLabel={rangeOpt.label}
            totals
          />
          <ScoreTable
            title="Clues, minigames and more"
            blurb="Everything else the Hiscores track alongside skills."
            label="Activity"
            names={others}
            rows={rows}
            rangeLabel={rangeOpt.label}
          />
        </>
      )}
    </>
  );
}
