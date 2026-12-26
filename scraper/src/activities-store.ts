import { promises as fs } from "node:fs";
import path from "node:path";
import type { HiscoresActivity } from "./hiscores.js";

export interface ActivitiesHistoryPoint {
  /** ISO timestamp. */
  t: string;
  /**
   * Scores that differ from the previous point, keyed by Hiscores activity
   * name. The first point of a file is the baseline and holds every score.
   */
  d: Record<string, number>;
}

/**
 * Per-player store of the non-skill Hiscores rows: boss kill counts, clue
 * scrolls, minigame scores, Collections Logged, and so on.
 *
 * Scores are keyed by name rather than by position because Jagex inserts new
 * bosses into the middle of the list, and history only records what changed
 * so an idle hour (or an idle boss) costs nothing.
 */
export interface ActivitiesFile {
  rsn: string;
  /** When any score last changed. */
  updatedAt: string;
  /** Latest known score per activity. Unranked activities are absent. */
  scores: Record<string, number>;
  history: ActivitiesHistoryPoint[];
}

/** Activities summary embedded in each `index.json` player entry. */
export interface ActivitiesIndexEntry {
  /** Path of the activities file relative to `data/`. */
  file: string;
  /** Number of activities the player has a score for. */
  tracked: number;
  updatedAt: string;
}

/** Directory (relative to the data dir) holding per-player activity files. */
export const ACTIVITIES_DIR = "activities";

export function rsnToActivitiesFile(rsn: string): string {
  return `${ACTIVITIES_DIR}/${rsn.trim().toLowerCase().replace(/\s+/g, "_")}.json`;
}

export async function readActivitiesFile(
  dataDir: string,
  rsn: string,
): Promise<ActivitiesFile | null> {
  try {
    const raw = await fs.readFile(
      path.join(dataDir, rsnToActivitiesFile(rsn)),
      "utf8",
    );
    return JSON.parse(raw) as ActivitiesFile;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

export async function writeActivitiesFile(
  dataDir: string,
  af: ActivitiesFile,
): Promise<void> {
  const file = path.join(dataDir, rsnToActivitiesFile(af.rsn));
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(af) + "\n", "utf8");
}

/**
 * Merge freshly fetched Hiscores activities into the stored file.
 *
 * The Hiscores report -1 for anything below its ranking threshold, which
 * means "unknown", not zero: those rows are skipped, so a score that drops
 * off the Hiscores keeps its last known value instead of being wiped.
 * Returns whether anything changed so callers can skip the write.
 */
export function applyActivities(
  existing: ActivitiesFile | null,
  rsn: string,
  ts: string,
  activities: readonly HiscoresActivity[],
): { file: ActivitiesFile; changed: boolean } {
  const scores = { ...(existing?.scores ?? {}) };
  const d: Record<string, number> = {};
  for (const a of activities) {
    if (!(a.score > 0) || scores[a.name] === a.score) continue;
    scores[a.name] = a.score;
    d[a.name] = a.score;
  }
  const moved = Object.keys(d).length > 0;
  const history = existing?.history ? [...existing.history] : [];
  if (moved) history.push({ t: ts, d });
  return {
    file: {
      rsn,
      updatedAt: moved || !existing ? ts : existing.updatedAt,
      scores,
      history,
    },
    changed: moved || !existing,
  };
}

export function activitiesIndexEntry(af: ActivitiesFile): ActivitiesIndexEntry {
  return {
    file: rsnToActivitiesFile(af.rsn),
    tracked: Object.keys(af.scores).length,
    updatedAt: af.updatedAt,
  };
}
