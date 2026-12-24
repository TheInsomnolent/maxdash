import { dailyGains, dayOfWeekDistribution, fmtXp, hourOfDayDistribution } from "./activity";
import { milestonesForPlayer, type Milestone } from "./milestones";
import { computePlayerRecords } from "./records";
import { MAX_XP, SKILLS, xpToLevel } from "./skills";
import { totalLevelFromSnapshot, type CaFile, type IndexFile, type PlayerFile } from "./store";

const DAY_MS = 86_400_000;
/**
 * A snapshot from late in the previous year is a fair "January 1st" baseline
 * only if it is this close to the year boundary; anything older would credit
 * last year's XP to this year.
 */
const MAX_BASELINE_AGE_DAYS = 14;

/**
 * The year Lumby Wrapped is reviewing, or null outside the festive window.
 * The window runs from Christmas Eve to New Year's Day inclusive, in the
 * viewer's local time; on New Year's Day it still reviews the year just ended.
 */
export function wrappedYear(now: Date = new Date()): number | null {
  const month = now.getMonth();
  const day = now.getDate();
  if (month === 11 && day >= 24) return now.getFullYear();
  if (month === 0 && day === 1) return now.getFullYear() - 1;
  return null;
}

/** The player's snapshots for one calendar year, plus a baseline just before it when available. */
function yearSlice(pf: PlayerFile, year: number): { slice: PlayerFile; fromMs: number; toMs: number } {
  const fromMs = new Date(year, 0, 1).getTime();
  const toMs = new Date(year + 1, 0, 1).getTime();
  const snaps = pf.snapshots;
  const first = snaps.findIndex((s) => Date.parse(s.t) >= fromMs);
  const inYear = first === -1 ? [] : snaps.slice(first).filter((s) => Date.parse(s.t) < toMs);
  const prev = first === -1 ? snaps.at(-1) : snaps[first - 1];
  const baseline =
    prev && inYear.length > 0 && fromMs - Date.parse(prev.t) <= MAX_BASELINE_AGE_DAYS * DAY_MS
      ? [prev]
      : [];
  return { slice: { ...pf, snapshots: [...baseline, ...inYear] }, fromMs, toMs };
}

export interface SkillYear {
  skill: string;
  xp: number;
  levels: number;
  endLevel: number;
}

export interface WrappedStats {
  rsn: string;
  year: number;
  /** False when there are fewer than two snapshots to diff for the year. */
  hasData: boolean;
  /** First and last snapshot the review is based on. */
  fromMs: number | null;
  toMs: number | null;
  xpGained: number;
  endXp: number;
  levelsGained: number;
  endLevel: number;
  /** Every skill with data, biggest XP gain first. */
  skills: SkillYear[];
  /** Least-trained skill that isn't 99 yet. */
  neglected: SkillYear | null;
  new99s: string[];
  /** Milestones observed during the year, most significant first. */
  milestones: Milestone[];
  activeDays: number;
  longestStreak: number;
  bestDay: { dayMs: number; xp: number } | null;
  bestSkillDay: { dayMs: number; skill: string; xp: number } | null;
  /** Overall XP gained per calendar month (Jan = 0). */
  months: number[];
  /** Local hour (0-23) and weekday (0 = Sunday) with the most XP, when known. */
  peakHour: number | null;
  peakDow: number | null;
}

/**
 * Change in one snapshot column across the year, using the first and last
 * snapshots that actually carry a value for it. Backfilled snapshots can lack
 * newer skill columns entirely and unranked skills are stored as -1, so
 * neither end can be assumed to be the first/last snapshot of the slice.
 */
function columnRange(snaps: PlayerFile["snapshots"], k: number): { start: number; end: number } | null {
  const known = (s: { s: number[] }) => s.s[k] != null && s.s[k] >= 0;
  const a = snaps.find(known);
  const b = snaps.filter(known).at(-1);
  if (!a || !b) return null;
  return { start: a.s[k], end: b.s[k] };
}

function peakIndex(values: number[]): number | null {
  let best = -1;
  for (let i = 0; i < values.length; i++) {
    if (values[i] > 0 && (best < 0 || values[i] > values[best])) best = i;
  }
  return best < 0 ? null : best;
}

export function computeWrapped(pf: PlayerFile, year: number): WrappedStats {
  const { slice, fromMs, toMs } = yearSlice(pf, year);
  const snaps = slice.snapshots;
  const last = snaps.at(-1);

  const skills: SkillYear[] = [];
  const new99s: string[] = [];
  for (let k = 1; k < SKILLS.length; k++) {
    const r = columnRange(snaps, k);
    if (!r) continue;
    const endLevel = xpToLevel(r.end);
    skills.push({
      skill: SKILLS[k],
      xp: Math.max(0, r.end - r.start),
      levels: Math.max(0, endLevel - xpToLevel(r.start)),
      endLevel,
    });
    if (r.start < MAX_XP && r.end >= MAX_XP) new99s.push(SKILLS[k]);
  }
  skills.sort((a, b) => b.xp - a.xp);

  const overall = columnRange(snaps, 0);
  const records = computePlayerRecords(slice);
  const milestones = milestonesForPlayer(slice)
    .filter((m) => Date.parse(m.t) >= fromMs)
    .sort((a, b) => b.weight - a.weight || b.value - a.value || Date.parse(b.t) - Date.parse(a.t));

  const months: number[] = new Array(12).fill(0);
  for (const d of dailyGains(slice, fromMs, toMs - 1)) months[new Date(d.dayMs).getMonth()] += d.xp;

  return {
    rsn: pf.rsn,
    year,
    hasData: snaps.length >= 2,
    fromMs: snaps.length ? Date.parse(snaps[0].t) : null,
    toMs: last ? Date.parse(last.t) : null,
    xpGained: overall ? Math.max(0, overall.end - overall.start) : 0,
    endXp: overall ? overall.end : 0,
    levelsGained: skills.reduce((n, s) => n + s.levels, 0),
    endLevel: last ? totalLevelFromSnapshot(last.s) : 0,
    skills,
    neglected: skills.filter((s) => s.endLevel < 99).at(-1) ?? null,
    new99s,
    milestones,
    activeDays: records.activeDays,
    longestStreak: records.longestStreak.length,
    bestDay: records.bestDay,
    bestSkillDay: records.bestSkillDay,
    months,
    peakHour: peakIndex(hourOfDayDistribution([slice], fromMs, toMs).map((b) => b.xp)),
    peakDow: peakIndex(dayOfWeekDistribution([slice], fromMs, toMs - 1).map((b) => b.xp)),
  };
}

export interface WrappedAward {
  title: string;
  blurb: string;
  rsn: string;
  value: string;
}

export interface GroupWrapped {
  year: number;
  /** One entry per tracked player, in roster order. */
  stats: WrappedStats[];
  awards: WrappedAward[];
}

/** Year in review for every tracked player, plus the group-wide awards. */
export function computeGroupWrapped(
  index: IndexFile,
  players: Record<string, PlayerFile>,
  year: number,
): GroupWrapped {
  const stats = index.players
    .map((p) => players[p.rsn])
    .filter((pf): pf is PlayerFile => Boolean(pf))
    .map((pf) => computeWrapped(pf, year));
  const ranked = stats.filter((s) => s.hasData);

  const awards: WrappedAward[] = [];
  const award = (
    title: string,
    blurb: string,
    metric: (s: WrappedStats) => number,
    value: (s: WrappedStats) => string,
    pick: "most" | "least" = "most",
  ) => {
    let winner: WrappedStats | null = null;
    for (const s of ranked) {
      const v = metric(s);
      if (pick === "most" && v <= 0) continue;
      if (!winner || (pick === "most" ? v > metric(winner) : v < metric(winner))) winner = s;
    }
    if (winner) awards.push({ title, blurb, rsn: winner.rsn, value: value(winner) });
  };

  award("Santa's Favourite", "Most XP gained all year", (s) => s.xpGained, (s) => `${fmtXp(s.xpGained)} xp`);
  award("Level Hoarder", "Most levels gained", (s) => s.levelsGained, (s) => `${s.levelsGained} levels`);
  award("Never Logs Out", "Most days with XP gained", (s) => s.activeDays, (s) => `${s.activeDays} days`);
  award("Unbreakable", "Longest daily streak", (s) => s.longestStreak, (s) => `${s.longestStreak} days in a row`);
  award("Big Day Energy", "Biggest single day", (s) => s.bestDay?.xp ?? 0, (s) => `${fmtXp(s.bestDay?.xp ?? 0)} xp`);
  award("Cape Collector", "Most new 99s", (s) => s.new99s.length, (s) => `${s.new99s.length} × 99`);
  if (ranked.length > 1) {
    award(
      "Lumbridge Homebody",
      "Barely left the castle courtyard",
      (s) => s.xpGained,
      (s) => `${fmtXp(s.xpGained)} xp`,
      "least",
    );
  }

  return { year, stats, awards };
}

/** 1-based position of a player for a metric among players with data (ties share the better rank). */
export function rankOf(
  group: GroupWrapped,
  rsn: string,
  metric: (s: WrappedStats) => number,
): { rank: number; of: number } | null {
  const ranked = group.stats.filter((s) => s.hasData);
  const me = ranked.find((s) => s.rsn === rsn);
  if (!me) return null;
  const mine = metric(me);
  return { rank: 1 + ranked.filter((s) => metric(s) > mine).length, of: ranked.length };
}

export interface CaYear {
  points: number;
  tier: string | null;
  pointsGained: number;
  tasksGained: number;
}

/** Combat Achievement progress during the year, from the tracked points history. */
export function caYear(cf: CaFile, year: number): CaYear | null {
  if (cf.status !== "ok") return null;
  const fromMs = new Date(year, 0, 1).getTime();
  const toMs = new Date(year + 1, 0, 1).getTime();
  const before = cf.history.filter((h) => Date.parse(h.t) < fromMs).at(-1);
  const inYear = cf.history.filter((h) => Date.parse(h.t) >= fromMs && Date.parse(h.t) < toMs);
  const start = before ?? inYear[0];
  const end = inYear.at(-1) ?? start;
  if (!start || !end) return null;
  const tasks = (h: { completed: number[] }) => h.completed.reduce((a, b) => a + b, 0);
  return {
    points: end.points,
    tier: cf.tierReached,
    pointsGained: Math.max(0, end.points - start.points),
    tasksGained: Math.max(0, tasks(end) - tasks(start)),
  };
}

export interface SkillFlavor {
  /** Persona for a player whose top skill this was. */
  title: string;
  quip: string;
  /** A familiar action and the XP it gives, to put a big number in perspective. */
  unit?: { xp: number; label: string };
}

export const SKILL_FLAVOR: Record<string, SkillFlavor> = {
  Attack: { title: "The Whacker", quip: "If it has hitpoints, you have hit it.", unit: { xp: 4, label: "points of damage dealt" } },
  Strength: { title: "The Gym Rat", quip: "Never skipped arm day at the Warriors' Guild.", unit: { xp: 4, label: "points of damage dealt" } },
  Defence: { title: "The Tank", quip: "Things hit you. You did not care.", unit: { xp: 4, label: "points of damage dealt" } },
  Ranged: { title: "The Sharpshooter", quip: "Pew pew, from a very safe distance.", unit: { xp: 4, label: "points of damage dealt" } },
  Hitpoints: { title: "The Survivor", quip: "Mostly health, a little bit of human." },
  Prayer: { title: "The Devout", quip: "The gilded altar knows you by name.", unit: { xp: 252, label: "dragon bones on a gilded altar" } },
  Magic: { title: "The Wizard", quip: "Probably alched something you shouldn't have.", unit: { xp: 65, label: "high alchs" } },
  Cooking: { title: "The Head Chef", quip: "The Lumbridge cook is nervous.", unit: { xp: 120, label: "lobsters cooked" } },
  Woodcutting: { title: "The Lumberjack", quip: "No tree in Gielinor is safe.", unit: { xp: 175, label: "yew logs chopped" } },
  Fletching: { title: "The Bowyer", quip: "Click, wait, click, wait, click.", unit: { xp: 75, label: "yew longbows strung" } },
  Fishing: { title: "The Angler", quip: "Peak relaxation. Some would say AFK.", unit: { xp: 110, label: "sharks caught" } },
  Firemaking: { title: "The Pyromaniac", quip: "Some people just want to watch logs burn.", unit: { xp: 135, label: "maple logs burned" } },
  Crafting: { title: "The Artisan", quip: "A chisel and a dream.", unit: { xp: 107.5, label: "diamonds cut" } },
  Smithing: { title: "The Blacksmith", quip: "Hammer time, all year long.", unit: { xp: 375, label: "rune platebodies smithed" } },
  Mining: { title: "The Rock Whisperer", quip: "Swing pick, get ore, repeat.", unit: { xp: 35, label: "iron ore mined" } },
  Herblore: { title: "The Apothecary", quip: "Your bank is 80% vials.", unit: { xp: 87.5, label: "prayer potions mixed" } },
  Agility: { title: "The Rooftop Regular", quip: "You chose the rooftops. Voluntarily.", unit: { xp: 570, label: "laps of the Seers' rooftops" } },
  Thieving: { title: "The Pickpocket", quip: "The Ardougne knights want a word.", unit: { xp: 84.3, label: "Ardougne knight pockets picked" } },
  Slayer: { title: "The Task Master", quip: "Another task, another hundred kills.", unit: { xp: 150, label: "abyssal demons slain" } },
  Farming: { title: "The Green Thumb", quip: "Ruled by the tree-run timer.", unit: { xp: 13_768, label: "magic trees grown" } },
  Runecraft: { title: "The Essence Hauler", quip: "Truly, a person of patience.", unit: { xp: 9, label: "nature runes' worth of essence" } },
  Hunter: { title: "The Trapper", quip: "The chinchompas never saw it coming.", unit: { xp: 265, label: "red chinchompas caught" } },
  Construction: { title: "The Home Improver", quip: "Built it. Removed it. Built it again.", unit: { xp: 480, label: "oak larders built" } },
  Sailing: { title: "The Sea Dog", quip: "Traded dry land for the open ocean." },
};
