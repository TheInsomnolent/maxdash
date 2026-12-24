import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useCaData, useData, type IndexEntry } from "../store";
import { MAX_XP, colorFor } from "../skills";
import { fmtXp } from "../activity";
import { AccountBadge } from "../components/AccountBadge";
import { CaTierIcon } from "../components/CaTierIcon";
import { PlayerImage } from "../components/PlayerImage";
import { SkillIcon } from "../components/SkillIcon";
import {
  SKILL_FLAVOR, caYear, computeGroupWrapped, rankOf, wrappedYear,
  type CaYear, type GroupWrapped, type WrappedStats,
} from "../wrapped";

/** "A Festive Party", the OSRS Christmas event track, streamed from the wiki. */
const MUSIC_URL = "https://oldschool.runescape.wiki/images/A_Festive_Party.ogg?45b6b";
const MUSIC_VOLUME = 0.35;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const fmtInt = (n: number) => Math.round(n).toLocaleString();
const fmtDay = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "long" });
const fmtHour = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "am" : "pm"}`;
const ordinal = (n: number) => {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
};

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Wrapped() {
  const { rsn } = useParams<{ rsn?: string }>();
  const { index, players } = useData();
  const year = wrappedYear();

  const group = useMemo(
    () => (index && year != null ? computeGroupWrapped(index, players, year) : null),
    [index, players, year],
  );

  if (!index || !group) return null;

  // Everyone we track is eligible: the global type / inactive filters are
  // deliberately not applied here.
  const entry = rsn ? index.players.find((p) => p.rsn === rsn) : undefined;
  const me = entry ? group.stats.find((s) => s.rsn === entry.rsn) : undefined;
  if (entry && me) return <WrappedStory key={entry.rsn} entry={entry} me={me} group={group} />;

  return (
    <div className="panel wrapped-picker">
      <h2>Lumby Wrapped {group.year}</h2>
      <p className="wrapped-picker-blurb">
        Your OSRS year in review, straight from Lumbridge. Pick your account, turn your sound on and
        settle in for a couple of minutes.
      </p>
      <div className="wrapped-picker-grid">
        {index.players.map((p) => (
          <Link
            key={p.rsn}
            to={`/wrapped/${encodeURIComponent(p.rsn)}`}
            className="wrapped-picker-card"
            style={{ borderColor: colorFor(p.rsn) }}
          >
            <PlayerImage rsn={p.rsn} size={72} />
            <span className="wrapped-picker-name">{p.rsn}</span>
            <AccountBadge type={p.type} size={14} showLabel />
          </Link>
        ))}
      </div>
    </div>
  );
}

// ----- story -----

interface Slide {
  key: string;
  /** How long the slide stays up before auto-advancing. */
  seconds: number;
  body: ReactNode;
}

type MusicState = "on" | "off" | "unavailable";

function WrappedStory({ entry, me, group }: { entry: IndexEntry; me: WrappedStats; group: GroupWrapped }) {
  const nav = useNavigate();
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [music, setMusic] = useState<MusicState>("off");
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const caFile = useCaData((s) => s.files[entry.rsn]);
  const loadCa = useCaData((s) => s.loadCa);
  useEffect(() => {
    if (entry.ca?.status === "ok") void loadCa(entry.rsn, entry.ca.file);
  }, [entry, loadCa]);
  const ca = useMemo(() => (caFile ? caYear(caFile, group.year) : null), [caFile, group.year]);

  const slides = useMemo(() => buildSlides(entry, me, group, ca), [entry, me, group, ca]);
  const count = slides.length;
  const current = Math.min(idx, count - 1);

  // Changing slide always resumes playback: a slide that mounts while paused
  // would otherwise sit frozen before its entrance animations.
  const goTo = useCallback(
    (target: (i: number) => number) => {
      setPaused(false);
      setIdx((i) => Math.max(0, Math.min(target(i), count - 1)));
    },
    [count],
  );
  const next = useCallback(() => goTo((i) => i + 1), [goTo]);
  const prev = useCallback(() => goTo((i) => i - 1), [goTo]);
  const close = useCallback(() => nav("/wrapped"), [nav]);

  // Music starts with the story. Browsers only allow that after a user
  // gesture (picking a player counts); when it is refused — e.g. the story
  // was opened from a direct link — the toggle stays available instead.
  useEffect(() => {
    const audio = new Audio(MUSIC_URL);
    audio.loop = true;
    audio.volume = MUSIC_VOLUME;
    audioRef.current = audio;
    let live = true;
    const onError = () => setMusic("unavailable");
    audio.addEventListener("error", onError);
    audio.play().then(
      () => { if (live) setMusic("on"); },
      () => {},
    );
    return () => {
      live = false;
      audio.removeEventListener("error", onError);
      audio.pause();
      audioRef.current = null;
    };
  }, []);

  const toggleMusic = () => {
    const audio = audioRef.current;
    if (!audio || music === "unavailable") return;
    if (music === "on") {
      audio.pause();
      setMusic("off");
    } else {
      audio.play().then(
        () => setMusic("on"),
        () => setMusic("unavailable"),
      );
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") prev();
      else if (e.key === "Escape") close();
      else if (e.key === " ") {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, prev, close]);

  // Tapping the left third goes back, anywhere else goes forward.
  const onStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button, a")) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (e.clientX - rect.left < rect.width / 3) prev();
    else next();
  };

  const slide = slides[current];
  const musicLabel =
    music === "on" ? "Music on" : music === "off" ? "Music off" : "Music unavailable";

  return (
    <div
      className={"wrapped-stage" + (paused ? " paused" : "")}
      style={{ "--player": colorFor(entry.rsn) } as CSSProperties}
      onClick={onStageClick}
      role="dialog"
      aria-label={`Lumby Wrapped ${group.year} for ${entry.rsn}`}
    >
      <Snow />
      <div className="wrapped-frame">
        <div className="wrapped-progress">
          {slides.map((s, i) => (
            <span key={s.key} className={i < current ? "done" : ""}>
              {i === current && (
                <i
                  key={current}
                  style={{ animationDuration: `${s.seconds}s` }}
                  onAnimationEnd={next}
                />
              )}
            </span>
          ))}
        </div>
        <div className="wrapped-controls">
          <span className="wrapped-brand">Lumby Wrapped {group.year}</span>
          <button onClick={prev} disabled={current === 0} aria-label="Previous">‹</button>
          <button onClick={() => setPaused((p) => !p)} aria-label={paused ? "Play" : "Pause"}>
            {paused ? "▶" : "❚❚"}
          </button>
          <button onClick={next} disabled={current === count - 1} aria-label="Next">›</button>
          <button
            onClick={toggleMusic}
            disabled={music === "unavailable"}
            className={music === "on" ? "active" : ""}
            aria-label={musicLabel}
            title={musicLabel}
          >
            {music === "on" ? "♫" : "♪"}
          </button>
          <button onClick={close} aria-label="Close">✕</button>
        </div>
        <section className="wrapped-slide" key={slide.key}>
          {slide.body}
          {slide.key === "outro" && (
            <div className="wrapped-actions">
              <button className="btn primary" onClick={() => goTo(() => 0)}>Replay</button>
              <Link className="btn" to="/wrapped">Pick another player</Link>
              <Link className="btn" to="/">Back to the dashboard</Link>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

// ----- slide building blocks -----

/** A block that fades up into place `delay` seconds after its slide appears. */
function Rise({ delay = 0, className = "", children }: { delay?: number; className?: string; children: ReactNode }) {
  return (
    <div className={`wrapped-rise ${className}`} style={{ animationDelay: `${delay}s` }}>
      {children}
    </div>
  );
}

/** A number that counts up from zero, the way an XP counter ticks. */
function CountUp({ value, delay = 0, seconds = 2 }: { value: number; delay?: number; seconds?: number }) {
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? value : 0));
  useEffect(() => {
    if (prefersReducedMotion()) {
      setShown(value);
      return;
    }
    let raf = 0;
    const start = performance.now() + delay * 1000;
    const tick = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - start) / (seconds * 1000)));
      setShown(value * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, delay, seconds]);
  return <>{fmtInt(shown)}</>;
}

/** Deterministic pseudo-random in [0, 1) so decorations are stable across renders. */
const jitter = (i: number, salt: number) => {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

function Snow() {
  return (
    <div className="wrapped-snow" aria-hidden="true">
      {Array.from({ length: 40 }, (_, i) => (
        <i
          key={i}
          style={{
            left: `${jitter(i, 1) * 100}%`,
            width: `${3 + jitter(i, 2) * 5}px`,
            height: `${3 + jitter(i, 2) * 5}px`,
            opacity: 0.35 + jitter(i, 3) * 0.6,
            animationDuration: `${7 + jitter(i, 4) * 9}s`,
            animationDelay: `${-jitter(i, 5) * 16}s`,
          }}
        />
      ))}
    </div>
  );
}

const FIREWORK_COLORS = ["#ffd54f", "#ff5252", "#69f0ae", "#40c4ff", "#ff80ab"];

/** Level-up fireworks: a few staggered bursts behind the slide content. */
function Fireworks() {
  return (
    <div className="wrapped-fireworks" aria-hidden="true">
      {Array.from({ length: 5 }, (_, b) => (
        <div
          key={b}
          className="wrapped-burst"
          style={{
            left: `${12 + jitter(b, 6) * 76}%`,
            top: `${8 + jitter(b, 7) * 45}%`,
            color: FIREWORK_COLORS[b % FIREWORK_COLORS.length],
          }}
        >
          {Array.from({ length: 12 }, (_, i) => (
            <i
              key={i}
              style={{ "--angle": `${i * 30}deg`, animationDelay: `${b * 0.55}s` } as CSSProperties}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Floating "+xp" drops, like the in-game XP tracker. */
function XpDrops({ skills }: { skills: Array<{ skill: string; xp: number }> }) {
  return (
    <div className="wrapped-xpdrops" aria-hidden="true">
      {skills.map((s, i) => (
        <span key={i} style={{ animationDelay: `${1 + i * 0.9}s` }}>
          <SkillIcon name={s.skill} size={20} /> +{fmtXp(s.xp)}
        </span>
      ))}
    </div>
  );
}

/** In-game chatbox style announcement. */
function ChatBox({ delay, children }: { delay?: number; children: ReactNode }) {
  return <Rise delay={delay} className="wrapped-chat">{children}</Rise>;
}

function RankLine({ group, rsn, metric, what }: {
  group: GroupWrapped;
  rsn: string;
  metric: (s: WrappedStats) => number;
  what: string;
}) {
  const r = rankOf(group, rsn, metric);
  if (!r || r.of < 2) return null;
  return (
    <>
      {r.rank === 1
        ? `Nobody we track ${what}.`
        : `That puts you ${ordinal(r.rank)} of the ${r.of} players we track.`}
    </>
  );
}

// ----- slides -----

function buildSlides(entry: IndexEntry, me: WrappedStats, group: GroupWrapped, ca: CaYear | null): Slide[] {
  const { rsn } = entry;
  const { year } = group;
  const slides: Slide[] = [];
  const quiet = !me.hasData || me.xpGained <= 0;

  slides.push({
    key: "intro",
    seconds: 9,
    body: (
      <>
        <Rise><div className="wrapped-kicker">Welcome back to Lumbridge</div></Rise>
        <Rise delay={0.5} className="wrapped-hero"><PlayerImage rsn={rsn} size={132} /></Rise>
        <Rise delay={1}><h1 className="wrapped-title">Lumby Wrapped</h1></Rise>
        <Rise delay={1.5}><div className="wrapped-year">{year}</div></Rise>
        <Rise delay={2.6}>
          <p className="wrapped-text">
            <strong>{rsn}</strong>, the Lumbridge Guide has been keeping notes. Here is your year in Gielinor.
          </p>
        </Rise>
        {me.fromMs != null && new Date(me.fromMs).getFullYear() === year && new Date(me.fromMs).getMonth() > 0 && (
          <Rise delay={4}>
            <p className="wrapped-note">We started tracking you on {fmtDay(me.fromMs)}, so the story starts there.</p>
          </Rise>
        )}
      </>
    ),
  });

  if (quiet) {
    slides.push({
      key: "quiet",
      seconds: 11,
      body: (
        <>
          <Rise><div className="wrapped-kicker">A quiet year</div></Rise>
          <Rise delay={0.8}><div className="wrapped-big">0 xp</div></Rise>
          <Rise delay={2}>
            <p className="wrapped-text">
              We didn't catch {rsn} gaining any XP in {year}. The cows outside the castle say they missed you.
            </p>
          </Rise>
          <ChatBox delay={3.5}>Hans: "I've walked around this castle all year. Where have you been?"</ChatBox>
        </>
      ),
    });
  } else {
    const top = me.skills[0];
    const topFive = me.skills.filter((s) => s.xp > 0).slice(0, 5);
    const flavor = SKILL_FLAVOR[top.skill];
    const nines = me.xpGained / MAX_XP;

    slides.push({
      key: "xp",
      seconds: 13,
      body: (
        <>
          <XpDrops skills={topFive} />
          <Rise><div className="wrapped-kicker">This year you gained</div></Rise>
          <Rise delay={0.6}><div className="wrapped-big"><CountUp value={me.xpGained} delay={0.6} seconds={2.5} /></div></Rise>
          <Rise delay={1}><div className="wrapped-unit">experience points</div></Rise>
          <Rise delay={4}>
            <p className="wrapped-text">
              {nines >= 2
                ? `That is enough to take ${Math.floor(nines)} skills from level 1 all the way to 99.`
                : nines >= 1
                  ? "That is enough to take a skill from level 1 all the way to 99."
                  : `That is ${Math.max(1, Math.round(nines * 100))}% of the way from level 1 to 99.`}
            </p>
          </Rise>
          <Rise delay={6.5}>
            <p className="wrapped-text">
              <RankLine group={group} rsn={rsn} metric={(s) => s.xpGained} what="gained more" />
            </p>
          </Rise>
        </>
      ),
    });

    if (me.levelsGained > 0) {
      const levelled = [...me.skills].filter((s) => s.levels > 0).sort((a, b) => b.levels - a.levels).slice(0, 6);
      slides.push({
        key: "levels",
        seconds: 13,
        body: (
          <>
            <Rise><div className="wrapped-kicker">You levelled up</div></Rise>
            <Rise delay={0.6}><div className="wrapped-big"><CountUp value={me.levelsGained} delay={0.6} /></div></Rise>
            <Rise delay={1}><div className="wrapped-unit">{me.levelsGained === 1 ? "time" : "times"}</div></Rise>
            <ChatBox delay={3}>
              Congratulations, your total level went from {fmtInt(me.endLevel - me.levelsGained)} to{" "}
              <strong>{fmtInt(me.endLevel)}</strong>.
            </ChatBox>
            <div className="wrapped-chips">
              {levelled.map((s, i) => (
                <Rise key={s.skill} delay={4.5 + i * 0.35} className="wrapped-chip">
                  <SkillIcon name={s.skill} size={22} /> +{s.levels} <span>→ {s.endLevel}</span>
                </Rise>
              ))}
            </div>
          </>
        ),
      });
    }

    if (topFive.length > 1) {
      slides.push({
        key: "skills",
        seconds: 15,
        body: (
          <>
            <Rise><div className="wrapped-kicker">Your top skills</div></Rise>
            <div className="wrapped-bars">
              {topFive.map((s, i) => (
                <Rise key={s.skill} delay={1 + i * 0.9} className="wrapped-bar-row">
                  <span className="wrapped-bar-rank">{i + 1}</span>
                  <SkillIcon name={s.skill} size={28} />
                  <div className="wrapped-bar-body">
                    <div className="wrapped-bar-label">
                      <span>{s.skill}</span>
                      <span>{fmtXp(s.xp)} xp</span>
                    </div>
                    <div className="wrapped-bar-track">
                      <i style={{ width: `${(s.xp / top.xp) * 100}%`, animationDelay: `${1.2 + i * 0.9}s` }} />
                    </div>
                  </div>
                </Rise>
              ))}
            </div>
            <Rise delay={7}>
              <p className="wrapped-text">
                {Math.round((top.xp / me.xpGained) * 100)}% of your year went into {top.skill}.
              </p>
            </Rise>
          </>
        ),
      });
    }

    if (flavor && top.xp > 0) {
      slides.push({
        key: "persona",
        seconds: 12,
        body: (
          <>
            <Rise><div className="wrapped-kicker">Your {year} persona</div></Rise>
            <Rise delay={0.8} className="wrapped-emblem"><SkillIcon name={top.skill} size={96} /></Rise>
            <Rise delay={1.8}><h1 className="wrapped-title">{flavor.title}</h1></Rise>
            <Rise delay={3}><p className="wrapped-text">{flavor.quip}</p></Rise>
            {flavor.unit && top.xp >= flavor.unit.xp && (
              <Rise delay={5}>
                <p className="wrapped-text">
                  {fmtXp(top.xp)} {top.skill} xp is roughly{" "}
                  <strong>{fmtInt(top.xp / flavor.unit.xp)}</strong> {flavor.unit.label}.
                </p>
              </Rise>
            )}
          </>
        ),
      });
    }

    if (me.neglected && me.neglected.skill !== top.skill) {
      const n = me.neglected;
      slides.push({
        key: "neglected",
        seconds: 11,
        body: (
          <>
            <Rise><div className="wrapped-kicker">Meanwhile, gathering dust</div></Rise>
            <Rise delay={0.8} className="wrapped-emblem dusty"><SkillIcon name={n.skill} size={96} /></Rise>
            <Rise delay={1.8}><h1 className="wrapped-title">{n.skill}</h1></Rise>
            <Rise delay={3}>
              <p className="wrapped-text">
                {n.xp > 0 ? `Just ${fmtInt(n.xp)} xp all year.` : "Not a single xp drop all year."}{" "}
                Level {n.endLevel} is not going anywhere.
              </p>
            </Rise>
            <Rise delay={5}><p className="wrapped-note">There's always {year + 1}.</p></Rise>
          </>
        ),
      });
    }

    const peakMonth = me.months.indexOf(Math.max(...me.months));
    if (me.months[peakMonth] > 0) {
      slides.push({
        key: "months",
        seconds: 15,
        body: (
          <>
            <Rise><div className="wrapped-kicker">Your year, month by month</div></Rise>
            <Rise delay={0.8} className="wrapped-months">
              {me.months.map((xp, m) => (
                <div key={m} className={"wrapped-month" + (m === peakMonth ? " peak" : "")}>
                  <div className="wrapped-month-col">
                    <i
                      style={{
                        height: `${(xp / me.months[peakMonth]) * 100}%`,
                        animationDelay: `${1 + m * 0.18}s`,
                      }}
                    />
                  </div>
                  <span>{MONTHS[m]}</span>
                </div>
              ))}
            </Rise>
            <Rise delay={4.5}>
              <p className="wrapped-text">
                <strong>{MONTHS_LONG[peakMonth]}</strong> was the big grind: {fmtXp(me.months[peakMonth])} xp.
              </p>
            </Rise>
            {me.peakDow != null && (
              <Rise delay={7}>
                <p className="wrapped-text">
                  You were at your most dangerous on <strong>{WEEKDAYS[me.peakDow]}s</strong>
                  {me.peakHour != null && <>, usually around <strong>{fmtHour(me.peakHour)}</strong></>}.
                </p>
              </Rise>
            )}
          </>
        ),
      });
    }

    if (me.activeDays > 0) {
      slides.push({
        key: "days",
        seconds: 12,
        body: (
          <>
            <Rise><div className="wrapped-kicker">You trained on</div></Rise>
            <Rise delay={0.6}><div className="wrapped-big"><CountUp value={me.activeDays} delay={0.6} /></div></Rise>
            <Rise delay={1}><div className="wrapped-unit">{me.activeDays === 1 ? "day" : "different days"}</div></Rise>
            {me.longestStreak > 1 && (
              <ChatBox delay={3.5}>
                Your longest streak was <strong>{me.longestStreak} days in a row</strong>. The Lumbridge Guide is impressed.
              </ChatBox>
            )}
            <Rise delay={6}>
              <p className="wrapped-text">
                <RankLine group={group} rsn={rsn} metric={(s) => s.activeDays} what="showed up more often" />
              </p>
            </Rise>
          </>
        ),
      });
    }

    if (me.bestDay) {
      const day = me.bestDay;
      const skillDay = me.bestSkillDay;
      slides.push({
        key: "bestday",
        seconds: 12,
        body: (
          <>
            <XpDrops skills={skillDay ? [skillDay, skillDay, skillDay] : []} />
            <Rise><div className="wrapped-kicker">Your biggest day</div></Rise>
            <Rise delay={0.8}><h1 className="wrapped-title">{fmtDay(day.dayMs)}</h1></Rise>
            <Rise delay={1.6}><div className="wrapped-big"><CountUp value={day.xp} delay={1.6} /></div></Rise>
            <Rise delay={2}><div className="wrapped-unit">xp in a single day</div></Rise>
            {skillDay && (
              <Rise delay={5}>
                <p className="wrapped-text">
                  {skillDay.dayMs === day.dayMs
                    ? <>Most of it was <strong>{skillDay.skill}</strong>: {fmtXp(skillDay.xp)} xp before bed.</>
                    : <>Your biggest single-skill session was <strong>{fmtXp(skillDay.xp)} {skillDay.skill}</strong> xp on {fmtDay(skillDay.dayMs)}.</>}
                </p>
              </Rise>
            )}
          </>
        ),
      });
    }

    const otherMilestones = me.milestones.filter((m) => m.kind !== "skill99" && m.kind !== "bigDay");
    if (me.new99s.length > 0 || otherMilestones.length > 0) {
      const listed = otherMilestones.slice(0, me.new99s.length > 0 ? 3 : 5);
      slides.push({
        key: "milestones",
        seconds: 15,
        body: (
          <>
            {me.new99s.length > 0 && <Fireworks />}
            <Rise>
              <div className="wrapped-kicker">{me.new99s.length > 0 ? "Fireworks over Lumbridge" : "Milestones unlocked"}</div>
            </Rise>
            {me.new99s.length > 0 && (
              <>
                <Rise delay={0.8}>
                  <h1 className="wrapped-title">
                    {me.new99s.length === 1 ? `99 ${me.new99s[0]}` : `${me.new99s.length} new 99s`}
                  </h1>
                </Rise>
                <div className="wrapped-capes">
                  {me.new99s.map((s, i) => (
                    <Rise key={s} delay={1.6 + i * 0.3} className="wrapped-cape">
                      <SkillIcon name={s} size={34} />
                      <span>99</span>
                    </Rise>
                  ))}
                </div>
              </>
            )}
            {listed.map((m, i) => (
              <ChatBox key={m.title} delay={(me.new99s.length > 0 ? 5 : 1) + i * 1.1}>
                {m.skill && <SkillIcon name={m.skill} size={18} />} Congratulations, you reached{" "}
                <strong>{m.title.replace(/^Level /, "level ").replace(/^Total /, "total ")}</strong>.
              </ChatBox>
            ))}
            {otherMilestones.length > listed.length && (
              <Rise delay={9}>
                <p className="wrapped-note">…and {otherMilestones.length - listed.length} more milestones along the way.</p>
              </Rise>
            )}
          </>
        ),
      });
    }

    if (ca && ca.pointsGained > 0) {
      slides.push({
        key: "ca",
        seconds: 12,
        body: (
          <>
            <Rise><div className="wrapped-kicker">Combat Achievements</div></Rise>
            {ca.tier && <Rise delay={0.8} className="wrapped-emblem"><CaTierIcon tier={ca.tier} size={96} /></Rise>}
            <Rise delay={1.6}><div className="wrapped-big">+<CountUp value={ca.pointsGained} delay={1.6} /></div></Rise>
            <Rise delay={2}><div className="wrapped-unit">points tracked this year</div></Rise>
            <Rise delay={4.5}>
              <p className="wrapped-text">
                {ca.tasksGained > 0 && <>That is <strong>{ca.tasksGained}</strong> tasks ticked off. </>}
                You are sitting on {fmtInt(ca.points)} points{ca.tier ? <>, with the <strong>{ca.tier}</strong> tier unlocked</> : null}.
              </p>
            </Rise>
          </>
        ),
      });
    }
  }

  const board = group.stats.filter((s) => s.hasData).sort((a, b) => b.xpGained - a.xpGained);
  if (board.length > 1 && board[0].xpGained > 0) {
    const place = board.findIndex((s) => s.rsn === rsn);
    slides.push({
      key: "board",
      seconds: 15,
      body: (
        <>
          <Rise><div className="wrapped-kicker">The {year} XP table</div></Rise>
          <div className="wrapped-bars">
            {board.map((s, i) => (
              <Rise key={s.rsn} delay={0.8 + i * 0.5} className={"wrapped-bar-row" + (s.rsn === rsn ? " me" : "")}>
                <span className="wrapped-bar-rank">{i + 1}</span>
                <PlayerImage rsn={s.rsn} size={28} />
                <div className="wrapped-bar-body">
                  <div className="wrapped-bar-label">
                    <span>{s.rsn}</span>
                    <span>{fmtXp(s.xpGained)} xp</span>
                  </div>
                  <div className="wrapped-bar-track">
                    <i
                      style={{
                        width: `${(s.xpGained / board[0].xpGained) * 100}%`,
                        animationDelay: `${1 + i * 0.5}s`,
                        background: colorFor(s.rsn),
                      }}
                    />
                  </div>
                </div>
              </Rise>
            ))}
          </div>
          {place >= 0 && (
            <Rise delay={1.5 + board.length * 0.5}>
              <p className="wrapped-text">
                You finished <strong>{ordinal(place + 1)}</strong> of {board.length}.
              </p>
            </Rise>
          )}
        </>
      ),
    });
  }

  if (group.awards.length > 0) {
    const won = group.awards.filter((a) => a.rsn === rsn).length;
    slides.push({
      key: "awards",
      seconds: 14,
      body: (
        <>
          <Rise><div className="wrapped-kicker">The {year} Lumby Awards</div></Rise>
          <div className="wrapped-awards">
            {group.awards.map((a, i) => (
              <Rise key={a.title} delay={0.8 + i * 0.7} className={"wrapped-award" + (a.rsn === rsn ? " me" : "")}>
                <PlayerImage rsn={a.rsn} size={36} />
                <div>
                  <div className="wrapped-award-title">{a.title}</div>
                  <div className="wrapped-award-sub">{a.blurb} · {a.rsn} · {a.value}</div>
                </div>
              </Rise>
            ))}
          </div>
          <Rise delay={1.5 + group.awards.length * 0.7}>
            <p className="wrapped-text">
              {won > 0
                ? <>You took home <strong>{won}</strong> of them.</>
                : <>No trophy this time. There's always {year + 1}.</>}
            </p>
          </Rise>
        </>
      ),
    });
  }

  const summary: Array<[string, string]> = quiet
    ? [["Total level", fmtInt(entry.totalLevel)], ["Total XP", fmtXp(entry.totalXp)]]
    : [
        ["XP gained", fmtXp(me.xpGained)],
        ["Levels gained", fmtInt(me.levelsGained)],
        ["Top skill", me.skills[0].skill],
        ["Days trained", fmtInt(me.activeDays)],
        ["Longest streak", `${me.longestStreak}d`],
        ["Total level", fmtInt(me.endLevel)],
      ];
  slides.push({
    key: "outro",
    seconds: 12,
    body: (
      <>
        <Rise><div className="wrapped-kicker">That's a wrap</div></Rise>
        <Rise delay={0.6} className="wrapped-card">
          <div className="wrapped-card-head">
            <PlayerImage rsn={rsn} size={64} />
            <div>
              <div className="wrapped-card-name">{rsn}</div>
              <div className="wrapped-card-sub">Lumby Wrapped {year}</div>
            </div>
          </div>
          <div className="wrapped-card-grid">
            {summary.map(([label, value]) => (
              <div key={label}>
                <span>{label}</span>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
        </Rise>
        <Rise delay={2}>
          <p className="wrapped-text">Merry Christmas and a happy New Year. See you in Gielinor in {year + 1}.</p>
        </Rise>
      </>
    ),
  });

  return slides;
}
