import { DROP_TABLES } from "./data/dropRates";
import type { ClogFile } from "./store";

export type DryLevel = "due" | "dry" | "very-dry" | "bone-dry";

export interface UniqueStatus {
  /** Drop table (grind) the item belongs to. */
  table: string;
  item: string;
  /** How many the player has logged. */
  quantity: number;
  /** Every boss that drops the item; `kc` is null when the Hiscores don't list it. */
  sources: Array<{ boss: string; rate: number; kc: number | null }>;
  /** Drops the player should have seen by now: Σ kills / rate. */
  expected: number;
  /** Chance of having received none in that many kills. */
  chanceOfNone: number;
  /** A source's kill count is unknown, so `expected` is a lower bound. */
  partial: boolean;
}

/** Share of players who'd still be waiting, below which a drop counts as lucky. */
const SPOONED_CHANCE = 0.25;

export function dryLevel(expected: number): DryLevel {
  if (expected >= 3) return "bone-dry";
  if (expected >= 2) return "very-dry";
  if (expected >= 1) return "dry";
  return "due";
}

export const DRY_LABEL: Record<DryLevel, string> = {
  due: "Not due yet",
  dry: "Dry",
  "very-dry": "Very dry",
  "bone-dry": "Bone dry",
};

/**
 * Compare a player's collection log against the curated drop tables.
 *
 * Only uniques from bosses the player has a Hiscores kill count for are
 * returned, and an item RuneProfile doesn't list is skipped rather than
 * assumed missing. Kill counts are lifetime totals, so for an item that is
 * already logged this says how lucky the *first* one was at best — the
 * kill it actually dropped on isn't recorded anywhere.
 */
export function uniqueStatuses(
  clog: ClogFile,
  scores: Record<string, number>,
): UniqueStatus[] {
  const quantities = new Map<string, number>();
  for (const tab of clog.tabs) {
    for (const page of tab.pages) {
      for (const item of page.items) {
        const key = item.name.toLowerCase();
        quantities.set(key, Math.max(quantities.get(key) ?? 0, item.quantity));
      }
    }
  }
  const kcByBoss = new Map<string, number>();
  for (const [name, score] of Object.entries(scores)) {
    kcByBoss.set(name.toLowerCase(), score);
  }

  const out: UniqueStatus[] = [];
  for (const table of DROP_TABLES) {
    for (const unique of table.uniques) {
      const quantity = quantities.get(unique.item.toLowerCase());
      if (quantity === undefined) continue;
      const sources = unique.sources.map((s) => ({
        ...s,
        kc: kcByBoss.get(s.boss.toLowerCase()) ?? null,
      }));
      if (sources.every((s) => s.kc === null)) continue;
      let expected = 0;
      let chanceOfNone = 1;
      for (const s of sources) {
        if (s.kc === null) continue;
        expected += s.kc / s.rate;
        chanceOfNone *= Math.pow(1 - 1 / s.rate, s.kc);
      }
      out.push({
        table: table.name,
        item: unique.item,
        quantity,
        sources,
        expected,
        chanceOfNone,
        partial: sources.some((s) => s.kc === null),
      });
    }
  }
  return out;
}

/** Uniques still missing from the log, driest first. */
export function missingUniques(all: readonly UniqueStatus[]): UniqueStatus[] {
  return all
    .filter((u) => u.quantity === 0)
    .sort((a, b) => b.expected - a.expected);
}

/**
 * Logged uniques the player had no business having yet: even at today's kill
 * count most players would still be waiting for their first.
 */
export function spoonedUniques(all: readonly UniqueStatus[]): UniqueStatus[] {
  return all
    .filter((u) => u.quantity > 0 && !u.partial && 1 - u.chanceOfNone < SPOONED_CHANCE)
    .sort((a, b) => a.expected - b.expected);
}
