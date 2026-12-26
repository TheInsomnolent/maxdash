/**
 * Curated unique drop rates used by the collection log dry-meter.
 *
 * Rates are "1 in N kills", off-task, as published on the OSRS Wiki
 * (https://oldschool.runescape.wiki). Only drops whose chance is a fixed
 * per-kill roll are listed: raids, Nex, the Nightmare, Zalcano, Wintertodt
 * and friends scale with points or contribution, so kill count alone can't
 * say how dry someone is there.
 *
 * `boss` must match the Hiscores activity name and `item` the collection log
 * item name (both compared case-insensitively). An item that drops from more
 * than one tracked boss lists every source so the kills are pooled.
 */

export interface DropSource {
  /** Hiscores activity name. */
  boss: string;
  /** Drop chance is 1 in `rate` per kill. */
  rate: number;
}

export interface UniqueDrop {
  /** Collection log item name. */
  item: string;
  sources: DropSource[];
}

export interface DropTable {
  /** Display name for the grind. */
  name: string;
  uniques: UniqueDrop[];
}

/** A table whose uniques all come from the one boss it's named after. */
function boss(name: string, rates: Record<string, number>): DropTable {
  return {
    name,
    uniques: Object.entries(rates).map(([item, rate]) => ({
      item,
      sources: [{ boss: name, rate }],
    })),
  };
}

/** The Gauntlet shares its uniques between the normal and corrupted modes. */
function gauntlet(item: string, normal: number, corrupted: number): UniqueDrop {
  return {
    item,
    sources: [
      { boss: "The Gauntlet", rate: normal },
      { boss: "The Corrupted Gauntlet", rate: corrupted },
    ],
  };
}

export const DROP_TABLES: DropTable[] = [
  // Unsired is 1/100; each entry is that multiplied by the item's share of the Font of Consumption.
  boss("Abyssal Sire", {
    "Abyssal dagger": 492.3,
    "Jar of miasma": 984.6,
    "Abyssal head": 1280,
    "Abyssal orphan": 2560,
  }),
  boss("Alchemical Hydra", {
    "Alchemical hydra heads": 256,
    "Hydra tail": 513,
    "Hydra leather": 514,
    "Hydra's claw": 1001,
    "Jar of chemicals": 2000,
    "Ikkle hydra": 3000,
  }),
  boss("Araxxor", {
    "Araxyte head": 250,
    "Araxyte fang": 600,
    "Jar of venom": 1500,
    "Nid": 3000,
  }),
  boss("Bryophyta", { "Bryophyta's essence": 118 }),
  boss("Cerberus", {
    "Primordial crystal": 512,
    "Pegasian crystal": 512,
    "Eternal crystal": 512,
    "Smouldering stone": 512,
    "Jar of souls": 2000,
    "Hellpuppy": 3000,
  }),
  boss("Commander Zilyana", {
    "Saradomin sword": 127,
    "Saradomin's light": 254,
    "Armadyl crossbow": 508,
    "Saradomin hilt": 508,
    "Pet zilyana": 5000,
  }),
  boss("Dagannoth Prime", {
    "Seers ring": 128,
    "Mud battlestaff": 128,
    "Pet dagannoth prime": 5000,
  }),
  boss("Dagannoth Rex", {
    "Berserker ring": 128,
    "Warrior ring": 128,
    "Pet dagannoth rex": 5000,
  }),
  boss("Dagannoth Supreme", {
    "Archers ring": 128,
    "Seercull": 128,
    "Pet dagannoth supreme": 5000,
  }),
  boss("General Graardor", {
    "Bandos chestplate": 381,
    "Bandos tassets": 381,
    "Bandos boots": 381,
    "Bandos hilt": 508,
    "Pet general graardor": 5000,
  }),
  boss("Giant Mole", { "Baby mole": 3000 }),
  boss("Grotesque Guardians", {
    "Granite gloves": 500,
    "Granite ring": 500,
    "Granite hammer": 750,
    "Black tourmaline core": 1000,
    "Noon": 3000,
    "Jar of stone": 5000,
  }),
  boss("K'ril Tsutsaroth", {
    "Steam battlestaff": 127,
    "Zamorakian spear": 127,
    "Staff of the dead": 508,
    "Zamorak hilt": 508,
    "Pet k'ril tsutsaroth": 5000,
  }),
  boss("Kalphite Queen", {
    "Kq head": 128,
    "Jar of sand": 2000,
    "Kalphite princess": 3000,
  }),
  boss("King Black Dragon", {
    "Kbd heads": 128,
    "Prince black dragon": 3000,
  }),
  boss("Kraken", {
    "Kraken tentacle": 400,
    "Trident of the seas (full)": 512,
    "Jar of dirt": 1000,
    "Pet kraken": 3000,
  }),
  boss("Kree'Arra", {
    "Armadyl helmet": 381,
    "Armadyl chestplate": 381,
    "Armadyl chainskirt": 381,
    "Armadyl hilt": 508,
    "Pet kree'arra": 5000,
  }),
  boss("Obor", { "Hill giant club": 118 }),
  boss("Phantom Muspah", {
    "Ancient icon": 50,
    "Venator shard": 100,
    "Muphin": 2500,
  }),
  boss("Sarachnis", {
    "Sarachnis cudgel": 384,
    "Jar of eyes": 2000,
    "Sraracha": 3000,
  }),
  boss("Scorpia", { "Scorpia's offspring": 2016 }),
  boss("Scurrius", { "Scurrius' spine": 33, "Scurry": 3000 }),
  boss("Skotizo", { "Dark claw": 25, "Skotos": 65, "Jar of darkness": 200 }),
  {
    name: "The Gauntlet",
    uniques: [
      gauntlet("Crystal weapon seed", 120, 50),
      gauntlet("Crystal armour seed", 120, 50),
      gauntlet("Enhanced crystal weapon seed", 2000, 400),
      gauntlet("Youngllef", 2000, 800),
    ],
  },
  boss("Thermonuclear Smoke Devil", {
    "Smoke battlestaff": 512,
    "Jar of smoke": 2000,
    "Pet smoke devil": 3000,
  }),
  boss("TzKal-Zuk", { "Jal-nib-rek": 100 }),
  boss("TzTok-Jad", { "Tzrek-jad": 200 }),
  boss("Vorkath", {
    "Dragonbone necklace": 1000,
    "Vorki": 3000,
    "Jar of decay": 3000,
    "Skeletal visage": 5000,
  }),
  // Two rolls of the main table per kill, so each is half the per-roll rate.
  boss("Zulrah", {
    "Tanzanite fang": 512,
    "Magic fang": 512,
    "Serpentine visage": 512,
    "Jar of swamp": 3000,
    "Pet snakeling": 4000,
    "Tanzanite mutagen": 6553.5,
    "Magma mutagen": 6553.5,
  }),
];
