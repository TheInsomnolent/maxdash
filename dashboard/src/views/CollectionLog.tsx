import { useEffect, useMemo, useState } from "react";
import {
  useData,
  useJsonFiles,
  type ActivitiesFile,
  type ClogFile,
  type ClogPage,
  type IndexEntry,
} from "../store";
import { colorFor } from "../skills";
import { AccountBadge } from "../components/AccountBadge";
import { Sparkline } from "../components/Sparkline";
import { detectGrinds } from "../bossing";
import {
  DRY_LABEL,
  dryLevel,
  missingUniques,
  spoonedUniques,
  uniqueStatuses,
  type UniqueStatus,
} from "../dryness";

const GUIDE_URL = "https://runeprofile.com/info/guide";
/** Rows shown in the dry-meter before "show all" is pressed. */
const DRY_PREVIEW_ROWS = 12;
/** Newly logged slots listed in the drop feed. */
const RECENT_SLOTS = 20;

const fmtWhen = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
    : "—";

const fmtRate = (rate: number) =>
  `1/${rate.toLocaleString(undefined, { maximumFractionDigits: 1 })}`;

const fmtChance = (p: number) =>
  p >= 0.1 ? `${Math.round(p * 100)}%` : p >= 0.001 ? `${(p * 100).toFixed(1)}%` : "<0.1%";

function Bar({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="bar">
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Prompt shown for accounts that have never uploaded a RuneProfile profile. */
function NotLinked({ rsn }: { rsn: string }) {
  return (
    <div className="panel ca-notlinked">
      <h2>{rsn} isn't linked to RuneProfile</h2>
      <p>
        The Hiscores only publish how many slots a player has filled, not which
        ones. The item-by-item log comes from RuneProfile, which needs the
        RuneLite plugin to upload a profile before anything shows up here.
      </p>
      <ol className="ca-steps">
        <li>
          Install the <strong>RuneProfile</strong> RuneLite plugin and log in on{" "}
          <strong>{rsn}</strong> — the{" "}
          <a href={GUIDE_URL} target="_blank" rel="noreferrer">
            RuneProfile setup guide
          </a>{" "}
          walks through it.
        </li>
        <li>Open the collection log in-game so the plugin can read it.</li>
        <li>Wait for maxdash to pick the profile up on its next hourly run.</li>
      </ol>
      <a className="btn primary" href={GUIDE_URL} target="_blank" rel="noreferrer">
        Open the RuneProfile guide
      </a>
    </div>
  );
}

function sourceText(u: UniqueStatus): string {
  return u.sources
    .map((s) => `${s.boss} · ${s.kc === null ? "kc unknown" : `${s.kc.toLocaleString()} kc`}`)
    .join(" + ");
}

function PagesPanel({ clog, scores }: { clog: ClogFile; scores: Record<string, number> }) {
  const [tabName, setTabName] = useState(clog.tabs[0]?.name ?? "");
  const [open, setOpen] = useState<string | null>(null);
  const tab = clog.tabs.find((t) => t.name === tabName) ?? clog.tabs[0];
  if (!tab) return null;

  const renderItems = (page: ClogPage) => (
    <tr className="clog-items-row">
      <td colSpan={4}>
        <div className="clog-items">
          {page.items.map((item) => (
            <span key={item.id} className={item.quantity > 0 ? "have" : ""}>
              {item.name}
              {item.quantity > 1 && ` ×${item.quantity.toLocaleString()}`}
            </span>
          ))}
        </div>
      </td>
    </tr>
  );

  return (
    <div className="panel">
      <h2>Pages</h2>
      <div className="range-bar" style={{ marginBottom: "0.75rem" }}>
        {clog.tabs.map((t) => (
          <button
            key={t.name}
            className={t.name === tab.name ? "active" : ""}
            onClick={() => {
              setTabName(t.name);
              setOpen(null);
            }}
          >
            {t.name} {t.obtained}/{t.total}
          </button>
        ))}
      </div>
      <div className="ca-scroll">
        <table>
          <thead>
            <tr>
              <th>Page</th>
              <th className="num">Slots</th>
              <th style={{ width: "30%" }}>Progress</th>
              <th className="num" title="Hiscores kill count, where the page is a boss">
                KC
              </th>
            </tr>
          </thead>
          <tbody>
            {tab.pages.map((page) => (
              <PageRows
                key={page.name}
                page={page}
                kc={scores[page.name]}
                open={open === page.name}
                onToggle={() => setOpen(open === page.name ? null : page.name)}
                renderItems={renderItems}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PageRows({
  page,
  kc,
  open,
  onToggle,
  renderItems,
}: {
  page: ClogPage;
  kc: number | undefined;
  open: boolean;
  onToggle: () => void;
  renderItems: (page: ClogPage) => JSX.Element;
}) {
  return (
    <>
      <tr className="ca-group-row" onClick={onToggle}>
        <td>
          <span className="ca-caret">{open ? "▾" : "▸"}</span> {page.name}
          {page.obtained === page.total && <span className="ca-good"> ✓</span>}
        </td>
        <td className="num">
          {page.obtained}/{page.total}
        </td>
        <td>
          <Bar value={page.obtained} max={page.total} />
        </td>
        <td className="num">{kc === undefined ? "" : kc.toLocaleString()}</td>
      </tr>
      {open && renderItems(page)}
    </>
  );
}

export function CollectionLog() {
  const { index } = useData();
  const files = useJsonFiles((s) => s.files);
  const loadingMap = useJsonFiles((s) => s.loading);
  const errorMap = useJsonFiles((s) => s.errors);
  const loadFile = useJsonFiles((s) => s.loadFile);

  const [picked, setPicked] = useState<string | null>(null);
  const [showAllDry, setShowAllDry] = useState(false);

  const accounts: IndexEntry[] = index?.players ?? [];
  const selected: IndexEntry | undefined =
    accounts.find((p) => p.rsn === picked) ??
    accounts.find((p) => p.clog?.status === "ok") ??
    accounts[0];

  const clogPath = selected?.clog?.file;
  const kcPath = selected?.activities?.file;
  useEffect(() => {
    if (clogPath) void loadFile(clogPath);
    if (kcPath) void loadFile(kcPath);
  }, [clogPath, kcPath, loadFile]);

  const clog = clogPath ? (files[clogPath] as ClogFile | undefined) : undefined;
  const kcFile = kcPath ? (files[kcPath] as ActivitiesFile | undefined) : undefined;
  const scores = useMemo(() => kcFile?.scores ?? {}, [kcFile]);

  const statuses = useMemo(() => (clog ? uniqueStatuses(clog, scores) : []), [clog, scores]);
  const missing = useMemo(() => missingUniques(statuses), [statuses]);
  const spooned = useMemo(() => spoonedUniques(statuses), [statuses]);
  const activeBosses = useMemo(
    () => new Set(detectGrinds(kcFile).map((g) => g.boss.toLowerCase())),
    [kcFile],
  );

  const standings = useMemo(
    () =>
      accounts
        .filter((p) => p.clog?.status === "ok")
        .sort((a, b) => b.clog!.obtained - a.clog!.obtained),
    [accounts],
  );

  const recent = useMemo(() => {
    if (!clog) return [];
    const where = new Map<number, { name: string; page: string }>();
    for (const tab of clog.tabs) {
      for (const page of tab.pages) {
        for (const item of page.items) {
          if (!where.has(item.id)) where.set(item.id, { name: item.name, page: page.name });
        }
      }
    }
    const out: Array<{ t: string; id: number; name: string; page: string }> = [];
    for (let i = clog.history.length - 1; i >= 0 && out.length < RECENT_SLOTS; i--) {
      const point = clog.history[i];
      for (const id of point.items ?? []) {
        const hit = where.get(id);
        if (hit && out.length < RECENT_SLOTS) out.push({ t: point.t, id, ...hit });
      }
    }
    return out;
  }, [clog]);

  if (!index) return null;

  const status = selected?.clog?.status;
  const loading = clogPath ? loadingMap[clogPath] : false;
  const loadError = clogPath ? errorMap[clogPath] : undefined;
  const dryCount = missing.filter((u) => u.expected >= 1).length;
  const shownMissing = showAllDry ? missing : missing.slice(0, DRY_PREVIEW_ROWS);

  return (
    <>
      <div className="panel">
        <div className="ca-head">
          <h2 style={{ margin: 0, border: 0, padding: 0 }}>Collection Log</h2>
          <label className="ca-account-picker">
            <span>Account</span>
            <select value={selected?.rsn ?? ""} onChange={(e) => setPicked(e.target.value)}>
              {accounts.map((p) => (
                <option key={p.rsn} value={p.rsn}>
                  {p.rsn}
                  {p.clog?.status === "ok"
                    ? ` — ${p.clog.obtained}/${p.clog.total}`
                    : p.clog?.status === "unlinked"
                      ? " — not linked"
                      : ""}
                </option>
              ))}
            </select>
          </label>
          {selected && <AccountBadge type={selected.type} showLabel />}
          <span className="spacer" />
          <span className="ca-updated">
            RuneProfile data as of {fmtWhen(selected?.clog?.updatedAt)}
          </span>
        </div>
        <p style={{ marginBottom: 0, color: "var(--text-dim)", fontSize: "0.9rem" }}>
          Slots filled, what dropped lately, and how overdue the missing boss
          uniques are given the kill count on the Hiscores.
        </p>
      </div>

      {standings.length > 0 && (
        <div className="panel">
          <h2>Group standings</h2>
          <table>
            <thead>
              <tr>
                <th>Player</th>
                <th className="num">Slots</th>
                <th style={{ width: "50%" }}>Progress</th>
              </tr>
            </thead>
            <tbody>
              {standings.map((p) => (
                <tr key={p.rsn} className="ca-group-row" onClick={() => setPicked(p.rsn)}>
                  <td>
                    <span
                      className="swatch"
                      style={{ background: colorFor(p.rsn), color: colorFor(p.rsn) }}
                    />
                    {p.rsn}
                  </td>
                  <td className="num">
                    {p.clog!.obtained.toLocaleString()}/{p.clog!.total.toLocaleString()}
                  </td>
                  <td>
                    <Bar value={p.clog!.obtained} max={p.clog!.total} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!selected?.clog && (
        <div className="panel">
          <div className="empty">
            No collection log captured for this account yet. It will appear
            after the next hourly snapshot run.
          </div>
        </div>
      )}

      {status === "unlinked" && selected && <NotLinked rsn={selected.rsn} />}

      {status === "error" && (
        <div className="error">
          RuneProfile lookup failed for {selected?.rsn}: {selected?.clog?.error}
        </div>
      )}

      {status === "ok" && loadError && (
        <div className="error">Failed to load collection log: {loadError}</div>
      )}
      {status === "ok" && !clog && loading && <div className="empty">Loading log…</div>}

      {status === "ok" && clog && (
        <>
          <div className="kpis ca-kpis">
            <div className="kpi">
              <div className="label">Slots obtained</div>
              <div className="value">
                {clog.obtained.toLocaleString()}
                <span className="ca-kpi-sub"> / {clog.total.toLocaleString()}</span>
              </div>
              <Bar value={clog.obtained} max={clog.total} />
              {clog.history.length > 1 && (
                <Sparkline values={clog.history.map((h) => h.obtained)} color="var(--accent)" />
              )}
            </div>
            {clog.tabs.map((tab) => (
              <div key={tab.name} className="kpi">
                <div className="label">{tab.name}</div>
                <div className="value">
                  {tab.obtained.toLocaleString()}
                  <span className="ca-kpi-sub"> / {tab.total.toLocaleString()}</span>
                </div>
                <Bar value={tab.obtained} max={tab.total} />
              </div>
            ))}
          </div>

          <div className="panel">
            <h2>Dry-meter</h2>
            <p className="kc-blurb">
              Missing boss uniques, most overdue first. <strong>Dryness</strong> is kills
              divided by the drop rate, so 1.0× is exactly on rate;{" "}
              <strong>odds</strong> is the share of players who would still have nothing
              after that many kills. Covers bosses with a fixed per-kill drop chance,
              using off-task rates from the OSRS Wiki.
            </p>
            {!kcFile ? (
              <div className="empty">
                No Hiscores kill counts for {clog.rsn} yet, so there's nothing to measure
                dryness against.
              </div>
            ) : missing.length === 0 ? (
              <div className="empty">
                Nothing missing from the bosses {clog.rsn} has a kill count for.
              </div>
            ) : (
              <>
                <div className="ca-kpi-note">
                  {dryCount === 0
                    ? "Not past the drop rate on anything yet."
                    : `Past the drop rate on ${dryCount} unique${dryCount === 1 ? "" : "s"}.`}
                </div>
                <div className="ca-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Unique</th>
                        <th>Kills</th>
                        <th className="num">Drop rate</th>
                        <th className="num">Dryness</th>
                        <th className="num" title="Chance of having no drop after this many kills">
                          Odds
                        </th>
                        <th>Verdict</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shownMissing.map((u) => {
                        const level = dryLevel(u.expected);
                        const active = u.sources.some((s) =>
                          activeBosses.has(s.boss.toLowerCase()),
                        );
                        return (
                          <tr key={`${u.table}/${u.item}`}>
                            <td>
                              {u.item}
                              {active && (
                                <span className="grind-tag on" title="Killed in the last 14 days">
                                  Active grind
                                </span>
                              )}
                            </td>
                            <td>{sourceText(u)}</td>
                            <td className="num">
                              {u.sources.map((s) => fmtRate(s.rate)).join(" · ")}
                            </td>
                            <td className="num">
                              {u.partial ? "≥ " : ""}
                              {u.expected.toFixed(1)}×
                            </td>
                            <td className="num">
                              {u.partial ? "≤ " : ""}
                              {fmtChance(u.chanceOfNone)}
                            </td>
                            <td>
                              <span className={`dry-flag ${level}`}>{DRY_LABEL[level]}</span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {missing.length > DRY_PREVIEW_ROWS && (
                  <button
                    className="btn small"
                    style={{ marginTop: "0.6rem" }}
                    onClick={() => setShowAllDry(!showAllDry)}
                  >
                    {showAllDry ? "Show fewer" : `Show all ${missing.length}`}
                  </button>
                )}
              </>
            )}
          </div>

          <div className="ca-two-col">
            <div className="panel">
              <h2>Spooned</h2>
              {spooned.length === 0 ? (
                <div className="empty">No drops ahead of the odds.</div>
              ) : (
                <div className="ca-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Unique</th>
                        <th>Kills</th>
                        <th
                          className="num"
                          title="Share of players who'd have one by this kill count"
                        >
                          Odds
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {spooned.map((u) => (
                        <tr key={`${u.table}/${u.item}`}>
                          <td>
                            {u.item}
                            {u.quantity > 1 && ` ×${u.quantity}`}
                          </td>
                          <td>{sourceText(u)}</td>
                          <td className="num">{fmtChance(1 - u.chanceOfNone)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <div className="panel">
              <h2>New slots</h2>
              {recent.length === 0 ? (
                <div className="empty">
                  Nothing new since tracking began on {fmtWhen(clog.history[0]?.t)}.
                </div>
              ) : (
                <div className="ca-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Item</th>
                        <th>Page</th>
                        <th>Seen</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recent.map((r) => (
                        <tr key={`${r.t}/${r.id}`}>
                          <td>{r.name}</td>
                          <td>{r.page}</td>
                          <td>{fmtWhen(r.t)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          <PagesPanel key={clog.rsn} clog={clog} scores={scores} />
        </>
      )}
    </>
  );
}
