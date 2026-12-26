import { promises as fs } from "node:fs";
import path from "node:path";
import type { ClogTab, RuneProfileClog } from "./runeprofile.js";
import type { CaStatus } from "./ca-store.js";

export interface ClogHistoryPoint {
  /** ISO timestamp. */
  t: string;
  /** Unique slots obtained at this time. */
  obtained: number;
  /**
   * Item ids first seen as obtained at this point. Absent on the baseline
   * point, where we can't tell old drops from new ones.
   */
  items?: number[];
}

export interface ClogFile {
  rsn: string;
  status: CaStatus;
  /** When the stored log last actually changed. */
  updatedAt: string;
  error?: string;
  obtained: number;
  total: number;
  tabs: ClogTab[];
  history: ClogHistoryPoint[];
}

/** Directory (relative to the data dir) holding per-player collection logs. */
export const CLOG_DIR = "clog";

export function rsnToClogFile(rsn: string): string {
  return `${CLOG_DIR}/${rsn.trim().toLowerCase().replace(/\s+/g, "_")}.json`;
}

export async function readClogFile(
  dataDir: string,
  rsn: string,
): Promise<ClogFile | null> {
  try {
    const raw = await fs.readFile(path.join(dataDir, rsnToClogFile(rsn)), "utf8");
    return JSON.parse(raw) as ClogFile;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

export async function writeClogFile(dataDir: string, cf: ClogFile): Promise<void> {
  const file = path.join(dataDir, rsnToClogFile(cf.rsn));
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(cf) + "\n", "utf8");
}

/** Ids of every slot the player has obtained (an item can sit on many pages). */
function obtainedIds(tabs: readonly ClogTab[]): Set<number> {
  const ids = new Set<number>();
  for (const tab of tabs) {
    for (const page of tab.pages) {
      for (const item of page.items) {
        if (item.quantity > 0) ids.add(item.id);
      }
    }
  }
  return ids;
}

/**
 * Merge a freshly fetched collection log into the stored file.
 *
 * History gets a new datapoint only when the obtained count moved or a slot
 * was filled, and that point names the newly filled slots so the dashboard
 * can show a drop feed. Returns whether anything changed — callers skip the
 * write when it didn't, keeping the hourly snapshot commits clean.
 */
export function applyClogSnapshot(
  existing: ClogFile | null,
  rsn: string,
  ts: string,
  log: RuneProfileClog,
): { file: ClogFile; changed: boolean } {
  const history = existing?.history ? [...existing.history] : [];
  const last = history.at(-1);
  // Without a previously stored log there is nothing to diff against.
  const hasBaseline = !!last && (existing?.tabs.length ?? 0) > 0;
  const before = obtainedIds(existing?.tabs ?? []);
  const fresh = hasBaseline
    ? [...obtainedIds(log.tabs)].filter((id) => !before.has(id))
    : [];

  const movedHistory = !last || last.obtained !== log.obtained || fresh.length > 0;
  if (movedHistory) {
    history.push({
      t: ts,
      obtained: log.obtained,
      ...(fresh.length > 0 ? { items: fresh } : {}),
    });
  }

  const file: ClogFile = {
    rsn,
    status: "ok",
    updatedAt: existing?.updatedAt ?? ts,
    obtained: log.obtained,
    total: log.total,
    tabs: log.tabs,
    history,
  };

  const changed =
    movedHistory ||
    !existing ||
    existing.status !== "ok" ||
    existing.error !== undefined ||
    existing.total !== file.total ||
    JSON.stringify(existing.tabs) !== JSON.stringify(file.tabs);

  if (changed) file.updatedAt = ts;
  return { file, changed };
}

/**
 * Record a non-OK fetch. Any previously stored log is preserved so the
 * dashboard can still render stale data for a player who has since unlinked.
 */
export function applyClogFailure(
  existing: ClogFile | null,
  rsn: string,
  ts: string,
  status: Exclude<CaStatus, "ok">,
  error: string,
): { file: ClogFile; changed: boolean } {
  const file: ClogFile = {
    rsn,
    status,
    updatedAt: existing?.updatedAt ?? ts,
    error,
    obtained: existing?.obtained ?? 0,
    total: existing?.total ?? 0,
    tabs: existing?.tabs ?? [],
    history: existing?.history ?? [],
  };
  const changed =
    !existing || existing.status !== status || existing.error !== error;
  if (changed) file.updatedAt = ts;
  return { file, changed };
}
