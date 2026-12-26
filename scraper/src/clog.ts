import { fetchCollectionLog, RuneProfileError } from "./runeprofile.js";
import {
  applyClogFailure,
  applyClogSnapshot,
  readClogFile,
  rsnToClogFile,
  writeClogFile,
  type ClogFile,
} from "./clog-store.js";
import type { CaStatus } from "./ca-store.js";

/** Collection log summary embedded in each `index.json` player entry. */
export interface ClogIndexEntry {
  /** Path of the collection log file relative to `data/`. */
  file: string;
  status: CaStatus;
  obtained: number;
  total: number;
  /** When the stored log last changed. */
  updatedAt: string;
  error?: string;
}

function indexEntry(file: ClogFile, error?: string): ClogIndexEntry {
  return {
    file: rsnToClogFile(file.rsn),
    status: file.status,
    obtained: file.obtained,
    total: file.total,
    updatedAt: file.updatedAt,
    ...(error ? { error } : {}),
  };
}

/**
 * Fetch + persist one player's collection log, returning the index entry.
 * Never throws for RuneProfile or stored-file problems, for the same reasons
 * as `snapshotCombatAchievements`.
 *
 * Pass `unlinkedReason` when another RuneProfile lookup in the same run has
 * already established the account isn't linked: the player is recorded as
 * `unlinked` without spending a request on a guaranteed 404.
 */
export async function snapshotCollectionLog(
  dataDir: string,
  rsn: string,
  ts: string,
  unlinkedReason?: string,
): Promise<ClogIndexEntry> {
  let existing: ClogFile | null = null;
  try {
    existing = await readClogFile(dataDir, rsn);
  } catch (err) {
    console.warn(
      `\n[clog] ignoring unreadable ${rsnToClogFile(rsn)}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  try {
    if (unlinkedReason !== undefined) {
      throw new RuneProfileError(rsn, 404, "NOT_FOUND", unlinkedReason);
    }
    const log = await fetchCollectionLog(rsn);
    // A 200 with no pages means RuneProfile hiccuped — never let it
    // overwrite good stored data.
    if (log.tabs.length === 0) {
      throw new Error("RuneProfile returned an empty collection log");
    }
    const { file, changed } = applyClogSnapshot(existing, rsn, ts, log);
    if (changed) await writeClogFile(dataDir, file);
    console.log(
      `${file.obtained}/${file.total} slots (${changed ? "updated" : "no change"})`,
    );
    return indexEntry(file);
  } catch (err) {
    const unlinked = err instanceof RuneProfileError && err.notFound;
    const msg = err instanceof Error ? err.message : String(err);
    const { file, changed } = applyClogFailure(
      existing,
      rsn,
      ts,
      unlinked ? "unlinked" : "error",
      msg,
    );
    if (changed) await writeClogFile(dataDir, file);
    console.log(unlinked ? "not linked to RuneProfile" : `error (${msg})`);
    return indexEntry(file, msg);
  }
}
