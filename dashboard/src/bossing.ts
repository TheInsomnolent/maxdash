import { startOfDay } from "date-fns";
import type { ActivitiesFile } from "./store";

/**
 * Hiscores rows that aren't boss kill counts. Everything else in the
 * activities list is treated as a boss, so a newly released boss shows up
 * without a code change; a newly released minigame needs adding here.
 */
const NON_BOSS = new Set([
  "soul wars zeal",
  "rifts closed",
  "colosseum glory",
  "collections logged",
]);
const NON_BOSS_PATTERN = /^(clue scrolls|bounty hunter)|( points| - rank)$/;

export function isBoss(activity: string): boolean {
  const name = activity.toLowerCase();
  return !NON_BOSS.has(name) && !NON_BOSS_PATTERN.test(name);
}

/** Sum of every boss kill count the Hiscores report for a player. */
export function totalBossKc(scores: Record<string, number>): number {
  let total = 0;
  for (const [name, score] of Object.entries(scores)) {
    if (isBoss(name)) total += score;
  }
  return total;
}

export interface ActivityGain {
  /** Score gained since the cutoff. */
  gained: number;
  /** Distinct local days on which the score went up. */
  activeDays: number;
  /** Timestamp of the most recent snapshot that saw an increase. */
  lastMs: number;
}

/**
 * Score gained per activity since `sinceMs`.
 *
 * The first time an activity is seen is never counted: the Hiscores only
 * list a boss once the player passes its ranking threshold, so that first
 * value is a lifetime total, not kills made that hour.
 */
export function gainsSince(
  file: ActivitiesFile | undefined,
  sinceMs: number,
): Map<string, ActivityGain> {
  const out = new Map<string, ActivityGain>();
  if (!file) return out;
  const cur = new Map<string, number>();
  const days = new Map<string, Set<number>>();
  for (const point of file.history) {
    const t = Date.parse(point.t);
    for (const [name, score] of Object.entries(point.d)) {
      const prev = cur.get(name);
      cur.set(name, score);
      if (prev === undefined || score <= prev || t < sinceMs) continue;
      const g = out.get(name) ?? { gained: 0, activeDays: 0, lastMs: t };
      g.gained += score - prev;
      g.lastMs = Math.max(g.lastMs, t);
      const seen = days.get(name) ?? new Set<number>();
      seen.add(startOfDay(new Date(t)).getTime());
      days.set(name, seen);
      g.activeDays = seen.size;
      out.set(name, g);
    }
  }
  return out;
}

/** How far back grind detection looks. */
export const GRIND_WINDOW_DAYS = 14;
/** Kills on at least this many separate days in the window make it a grind. */
export const GRIND_MIN_DAYS = 3;

export interface Grind extends ActivityGain {
  boss: string;
  /** Current kill count. */
  kc: number;
  /** True for a sustained grind, false for a boss merely visited in the window. */
  grinding: boolean;
}

/**
 * Bosses a player has been killing over the last `GRIND_WINDOW_DAYS`, most
 * committed first. Kills aren't comparable between bosses (a Zulrah kill is
 * not a Wintertodt game), so commitment is measured in days the player came
 * back to the boss, with kills as the tie-break.
 */
export function detectGrinds(
  file: ActivitiesFile | undefined,
  nowMs: number = Date.now(),
): Grind[] {
  const since = nowMs - GRIND_WINDOW_DAYS * 86_400_000;
  const grinds: Grind[] = [];
  for (const [boss, gain] of gainsSince(file, since)) {
    if (!isBoss(boss)) continue;
    grinds.push({
      ...gain,
      boss,
      kc: file?.scores[boss] ?? 0,
      grinding: gain.activeDays >= GRIND_MIN_DAYS,
    });
  }
  return grinds.sort(
    (a, b) => b.activeDays - a.activeDays || b.gained - a.gained,
  );
}
