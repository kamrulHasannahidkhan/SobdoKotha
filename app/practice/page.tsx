"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useStore } from "@/lib/store";
import { isDue, isNew, isWeak } from "@/lib/srs";
import { DECKS, deckOf } from "@/lib/decks";
import { acceptedAnswers, findClozeBlank, firstGrapheme, normalize, shuffle } from "@/lib/utils";
import { SpeakButton } from "@/components/SpeakButton";
import type { Direction, Word } from "@/lib/types";

type Mode = "flash" | "choice" | "type" | "cloze" | "synant" | "game";
type DirSetting = Direction | "mixed";
type Source = "due" | "new" | "weak" | "starred" | "all" | "range";
type Order = "shuffled" | "serial";
type Item = { id: string; dir: Direction; tries: number };
type Range = { from: number; to: number };
type Group = { id: string; label: string; words: Word[] };

const DEFAULT_RANGE: Range = { from: 1, to: 20 };

const promptOf = (w: Word, d: Direction) => (d === "en-bn" ? w.english : w.bangla);
const answerOf = (w: Word, d: Direction) => (d === "en-bn" ? w.bangla : w.english);
const promptLang = (d: Direction) => (d === "en-bn" ? "en" : "bn");
const answerLang = (d: Direction) => (d === "en-bn" ? "bn" : "en");

const GAME_STREAK_CAP = 5;
const GAME_POINTS_BASE = 10;
const GAME_POINTS_PER_STREAK = 2;
const pointsFor = (streakBefore: number) => GAME_POINTS_BASE + Math.min(streakBefore, GAME_STREAK_CAP) * GAME_POINTS_PER_STREAK;

/**
 * All non-empty example sentences a word has, in order (simple, compound,
 * complex). Some saved words have all 3 sentences bundled into the single
 * `example` field (example2/example3 left empty) — when that's the only
 * field set, split it on sentence boundaries so each sentence is still
 * usable on its own.
 */
function examplesOf(w: Word): string[] {
  const raw = [w.example, w.example2, w.example3].filter((s): s is string => !!s && s.trim().length > 0);
  if (raw.length === 1) {
    const parts = raw[0].split(/(?<=[.!?;])\s+/).map((s) => s.trim()).filter(Boolean);
    if (parts.length > 1) return parts.slice(0, 3);
  }
  return raw;
}

function hasClozeBlank(w: Word) {
  return examplesOf(w).some((ex) => findClozeBlank(ex, w.english));
}

function hasSynAnt(w: Word) {
  return w.synonyms.length > 0 || w.antonyms.length > 0;
}

function eligible(words: Word[], tag: string, extra?: (w: Word) => boolean) {
  return words.filter((w) => {
    if (tag && !w.tags.includes(tag)) return false;
    if (extra && !extra(w)) return false;
    return true;
  });
}

function pool(words: Word[], source: Source, tag: string, extra?: (w: Word) => boolean) {
  const now = Date.now();
  return eligible(words, tag, extra).filter((w) => {
    switch (source) {
      case "due": return isDue(w, now);
      case "new": return isNew(w);
      case "weak": return isWeak(w);
      case "starred": return w.starred;
      default: return true; // "all" and "range" (range is sliced per list)
    }
  });
}

/** The part of a list a range picks: positions from..to, clamped to what is available. */
function sliceRange(base: Word[], r: Range) {
  if (base.length === 0) return [];
  const from = Math.max(1, Math.min(r.from || 1, base.length));
  const to = Math.max(from, Math.min(r.to || from, base.length));
  return base.slice(from - 1, to);
}

function buildQueue(
  groups: Group[],
  ranges: Record<string, Range>,
  source: Source,
  tag: string,
  count: number,
  dir: DirSetting,
  extra: ((w: Word) => boolean) | undefined,
  order: Order,
): Item[] {
  let list: Word[];
  if (source === "range") {
    // Each chosen list contributes its own range, kept in list order (first list first).
    list = groups.flatMap((g) => sliceRange(eligible(g.words, tag, extra), ranges[g.id] ?? DEFAULT_RANGE));
    if (order === "shuffled") list = shuffle(list);
  } else {
    list = pool(groups.flatMap((g) => g.words), source, tag, extra);
    if (order === "shuffled") list = shuffle(list);
    if (count > 0) list = list.slice(0, count);
  }
  return list.map((w) => ({
    id: w.id,
    dir: dir === "mixed" ? (Math.random() < 0.5 ? "en-bn" : "bn-en") : dir,
    tries: 0,
  }));
}

/* ---------- small pieces ---------- */

function Segmented<T extends string | number>({ legend, value, onChange, options }: {
  legend: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; disabled?: boolean }[];
}) {
  return (
    <fieldset className="seg">
      <legend>{legend}</legend>
      <div>
        {options.map((o) => (
          <label key={String(o.value)} className={o.disabled ? "off" : ""}>
            <input type="radio" name={legend} checked={value === o.value} disabled={o.disabled} onChange={() => onChange(o.value)} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Prompt({ word, dir }: { word: Word; dir: Direction }) {
  return (
    <>
      <p className="prompt" lang={promptLang(dir)}>{promptOf(word, dir)}</p>
      {word.pos && dir === "en-bn" && <p className="muted pos-line">{word.pos}</p>}
      {dir === "en-bn" && <SpeakButton text={word.english} />}
    </>
  );
}

function Example({ word }: { word: Word }) {
  return word.example ? <p className="muted example">{word.example}</p> : null;
}

type CardProps = { word: Word; dir: Direction; onDone: (correct: boolean) => void };

/* ---------- flashcards ---------- */

function Flash({ word, dir, onDone }: CardProps) {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const onControl = (e.target as HTMLElement).closest("button,input,textarea,select");
      if (!shown) {
        if ((e.key === " " || e.key === "Enter") && !onControl) { e.preventDefault(); setShown(true); }
      } else {
        if (e.key === "ArrowLeft" || e.key === "1") onDone(false);
        if (e.key === "ArrowRight" || e.key === "2") onDone(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, onDone]);

  return (
    <>
      <div className="card">
        <Prompt word={word} dir={dir} />
        {shown && (
          <div className="answer">
            <p lang={answerLang(dir)}>{answerOf(word, dir)}</p>
            <Example word={word} />
            {dir === "bn-en" && <SpeakButton text={word.english} />}
          </div>
        )}
      </div>
      <div className="actions">
        {!shown ? (
          <button className="btn primary" onClick={() => setShown(true)}>Show answer <kbd>Space</kbd></button>
        ) : (
          <>
            <button className="btn bad" onClick={() => onDone(false)}>Missed it <kbd>←</kbd></button>
            <button className="btn good" onClick={() => onDone(true)}>Got it <kbd>→</kbd></button>
          </>
        )}
      </div>
    </>
  );
}

/* ---------- multiple choice ---------- */

function Choice({ word, dir, onDone }: CardProps) {
  const { words } = useStore();
  const answer = answerOf(word, dir);
  const options = useMemo(() => {
    const others = shuffle(words.filter((w) => w.id !== word.id && answerOf(w, dir) !== answer).map((w) => answerOf(w, dir)));
    return shuffle([answer, ...Array.from(new Set(others)).slice(0, 3)]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [word.id, dir]);
  const [picked, setPicked] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (picked === null) {
        const n = parseInt(e.key, 10);
        if (n >= 1 && n <= options.length) setPicked(options[n - 1]);
      } else if ((e.key === "Enter" || e.key === " ") && !(e.target as HTMLElement).closest("button")) {
        e.preventDefault();
        onDone(picked === answer);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picked, options, answer, onDone]);

  return (
    <>
      <div className="card compact">
        <Prompt word={word} dir={dir} />
      </div>
      <div className="options" role="group" aria-label="Choose the meaning">
        {options.map((o, i) => {
          const state = picked === null ? "" : o === answer ? "good" : o === picked ? "bad" : "dim";
          return (
            <button key={o} className={`opt ${state}`} lang={answerLang(dir)} disabled={picked !== null} onClick={() => setPicked(o)}>
              <kbd>{i + 1}</kbd>
              {o}
            </button>
          );
        })}
      </div>
      {picked !== null && (
        <>
          <p className={`verdict ${picked === answer ? "good" : "bad"}`} role="status">
            {picked === answer ? "Correct." : "Not quite."}
          </p>
          <Example word={word} />
          <div className="actions">
            <button className="btn primary" autoFocus onClick={() => onDone(picked === answer)}>Next <kbd>Enter</kbd></button>
          </div>
        </>
      )}
    </>
  );
}

/* ---------- typing ---------- */

function Type({ word, dir, onDone }: CardProps) {
  const answer = answerOf(word, dir);
  const [value, setValue] = useState("");
  const [result, setResult] = useState<boolean | null>(null);
  const [hint, setHint] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function check() {
    if (!value.trim()) return;
    setResult(acceptedAnswers(answer).includes(normalize(value)));
  }

  return (
    <>
      <div className="card compact">
        <Prompt word={word} dir={dir} />
      </div>
      <div className="typebox">
        <label htmlFor="typed">Type the {dir === "en-bn" ? "Bangla" : "English"} meaning</label>
        <input
          id="typed"
          ref={inputRef}
          autoFocus
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          lang={answerLang(dir)}
          value={value}
          readOnly={result !== null}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (result === null) check();
            else onDone(result);
          }}
        />
        {result === null && hint && <p className="muted">Starts with <b lang={answerLang(dir)}>{firstGrapheme(answer)}</b></p>}
      </div>
      {result === null ? (
        <div className="actions">
          <button className="btn primary" onClick={check} disabled={!value.trim()}>Check <kbd>Enter</kbd></button>
          <button className="btn" onClick={() => setHint(true)} disabled={hint}>Hint</button>
          <button className="btn ghost" onClick={() => setResult(false)}>I don’t know</button>
        </div>
      ) : (
        <>
          <p className={`verdict ${result ? "good" : "bad"}`} role="status">
            {result ? "Correct." : <>Not quite. The answer is <b lang={answerLang(dir)}>{answer}</b></>}
          </p>
          <Example word={word} />
          <div className="actions">
            <button className="btn primary" onClick={() => onDone(result)}>Next <kbd>Enter</kbd></button>
            {!result && value.trim() && (
              <button className="btn" onClick={() => setResult(true)}>Count as correct</button>
            )}
          </div>
        </>
      )}
    </>
  );
}

/* ---------- fill in the blank: all example sentences, answered by 4-option pick ---------- */

function Cloze({ word, onDone }: CardProps) {
  const { words } = useStore();

  const blanks = useMemo(() => {
    return examplesOf(word)
      .map((ex) => findClozeBlank(ex, word.english))
      .filter((b): b is NonNullable<typeof b> => !!b);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [word.id]);

  const options = useMemo(() => {
    const correct = word.english;
    const others = shuffle(
      words
        .filter((w) => w.id !== word.id && normalize(w.english) !== normalize(correct))
        .map((w) => w.english),
    );
    return shuffle([correct, ...Array.from(new Set(others)).slice(0, 3)]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [word.id]);

  const [picked, setPicked] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (blanks.length === 0) return;
      if (picked === null) {
        const n = parseInt(e.key, 10);
        if (n >= 1 && n <= options.length) setPicked(options[n - 1]);
      } else if ((e.key === "Enter" || e.key === " ") && !(e.target as HTMLElement).closest("button")) {
        e.preventDefault();
        onDone(normalize(picked) === normalize(word.english));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picked, options, blanks.length, word.english, onDone]);

  if (blanks.length === 0) {
    return (
      <>
        <div className="card compact">
          <p className="prompt" lang="bn">{word.bangla}</p>
          <p className="muted pos-line">No usable example sentence for this word.</p>
        </div>
        <div className="actions">
          <button className="btn primary" onClick={() => onDone(false)}>Skip <kbd>Enter</kbd></button>
        </div>
      </>
    );
  }

  const correct = picked !== null && normalize(picked) === normalize(word.english);

  return (
    <>
      <div className="card compact">
        {word.pos && <p className="muted pos-line">{word.pos}</p>}
        {blanks.map((b, i) => (
          <p key={i} className="prompt cloze-sentence" lang="en">
            {b.before}
            <span className="cloze-gap">{picked === null ? "_____" : word.english}</span>
            {b.after}
          </p>
        ))}
      </div>
      <div className="options" role="group" aria-label="Choose the missing word">
        {options.map((o, i) => {
          const state = picked === null ? "" : normalize(o) === normalize(word.english) ? "good" : o === picked ? "bad" : "dim";
          return (
            <button key={o} className={`opt ${state}`} lang="en" disabled={picked !== null} onClick={() => setPicked(o)}>
              <kbd>{i + 1}</kbd>
              {o}
            </button>
          );
        })}
      </div>
      {picked !== null && (
        <>
          <p className={`verdict ${correct ? "good" : "bad"}`} role="status">
            {correct ? "Correct." : "Not quite."} <b lang="bn">{word.bangla}</b>
          </p>
          <SpeakButton text={word.english} />
          <div className="actions">
            <button className="btn primary" autoFocus onClick={() => onDone(correct)}>Next <kbd>Enter</kbd></button>
          </div>
        </>
      )}
    </>
  );
}

/* ---------- synonyms & antonyms ---------- */

function SynAnt({ word, onDone }: CardProps) {
  const relation = useMemo(() => {
    const hasSyn = word.synonyms.length > 0;
    const hasAnt = word.antonyms.length > 0;
    if (hasSyn && hasAnt) return Math.random() < 0.5 ? "synonym" : "antonym";
    return hasSyn ? "synonym" : "antonym";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [word.id]);
  const answers = relation === "synonym" ? word.synonyms : word.antonyms;
  const normAnswers = useMemo(() => answers.map((a) => normalize(a)), [answers]);
  const [value, setValue] = useState("");
  const [result, setResult] = useState<boolean | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  function check() {
    if (!value.trim()) return;
    setResult(normAnswers.includes(normalize(value)));
  }

  if (answers.length === 0) {
    return (
      <>
        <div className="card compact">
          <p className="prompt" lang="en">{word.english}</p>
          <p className="muted pos-line">No synonyms or antonyms saved for this word.</p>
        </div>
        <div className="actions">
          <button className="btn primary" onClick={() => onDone(false)}>Skip <kbd>Enter</kbd></button>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="card compact">
        <p className="prompt" lang="en">{word.english}</p>
        <p className="muted pos-line">
          {word.bangla}
          {word.pos ? ` · ${word.pos}` : ""}
        </p>
        <SpeakButton text={word.english} />
      </div>
      <div className="typebox">
        <label htmlFor="synant-typed">Type a {relation}</label>
        <input
          id="synant-typed"
          ref={inputRef}
          autoFocus
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          lang="en"
          value={value}
          readOnly={result !== null}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (result === null) check();
            else onDone(result);
          }}
        />
      </div>
      {result === null ? (
        <div className="actions">
          <button className="btn primary" onClick={check} disabled={!value.trim()}>Check <kbd>Enter</kbd></button>
          <button className="btn ghost" onClick={() => setResult(false)}>I don’t know</button>
        </div>
      ) : (
        <>
          <p className={`verdict ${result ? "good" : "bad"}`} role="status">
            {result ? "Correct." : <>Not quite. Accepted: <b lang="en">{answers.join(", ")}</b></>}
          </p>
          <div className="actions">
            <button className="btn primary" onClick={() => onDone(result)}>Next <kbd>Enter</kbd></button>
            {!result && value.trim() && (
              <button className="btn" onClick={() => setResult(true)}>Count as correct</button>
            )}
          </div>
        </>
      )}
    </>
  );
}

/* ---------- a session ---------- */

function Session({ initial, mode, onExit, onAgain }: { initial: Item[]; mode: Mode; onExit: () => void; onAgain: () => void }) {
  const { words, recordAnswer, recordGameResult, gameResults } = useStore();
  const [queue, setQueue] = useState<Item[]>(initial);
  const [idx, setIdx] = useState(0);
  const [log, setLog] = useState<{ id: string; correct: boolean }[]>([]);
  const [points, setPoints] = useState(0);
  const [streak, setStreak] = useState(0);
  const bestStreakRef = useRef(0);
  const recordedRef = useRef(false);
  const byId = useMemo(() => new Map(words.map((w) => [w.id, w])), [words]);

  const item = queue[idx];
  const word = item ? byId.get(item.id) : undefined;
  const finished = idx >= queue.length;
  const isGame = mode === "game";

  function onDone(correct: boolean) {
    if (!item) return;
    if (item.tries === 0) {
      recordAnswer(item.id, correct);
      setLog((l) => [...l, { id: item.id, correct }]);
      if (isGame) {
        const gained = correct ? pointsFor(streak) : 0;
        setPoints((p) => p + gained);
        setStreak((s) => {
          const next = correct ? s + 1 : 0;
          bestStreakRef.current = Math.max(bestStreakRef.current, next);
          return next;
        });
      }
    }
    if (!correct && item.tries < 2) setQueue((q) => [...q, { ...item, tries: item.tries + 1 }]);
    setIdx((i) => i + 1);
  }

  if (finished || !word) {
    const right = log.filter((l) => l.correct).length;
    const missed = log.filter((l) => !l.correct).map((l) => byId.get(l.id)).filter((w): w is Word => !!w);

    if (isGame && log.length > 0 && !recordedRef.current) {
      recordedRef.current = true;
      recordGameResult({ total: log.length, correct: right, points, bestStreak: bestStreakRef.current });
    }
    const previousBest = isGame
      ? gameResults.filter((r) => r.total === log.length).reduce<number>((m, r) => Math.max(m, r.points), 0)
      : 0;
    const isNewBest = isGame && log.length > 0 && points >= previousBest;

    return (
      <>
        <h1>{isGame ? "Test complete" : "Session complete"}</h1>
        <p className="lede">
          {log.length === 0
            ? "No answers this time."
            : isGame
              ? <>{right} of {log.length} correct ({Math.round((right / log.length) * 100)}%) — {points} points{isNewBest && <span className="chip"> New best</span>}</>
              : `${right} of ${log.length} right on the first try (${Math.round((right / log.length) * 100)}%).`}
        </p>
        {missed.length > 0 && (
          <section className="block">
            <h2>To look at again</h2>
            <ul className="missed">
              {missed.map((w) => (
                <li key={w.id}>
                  <span>{w.english}</span>
                  <span lang="bn">{w.bangla}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className="actions">
          <button className="btn primary" onClick={onAgain}>{isGame ? "Play again" : "Practice again"}</button>
          <button className="btn" onClick={onExit}>Change settings</button>
          <Link href="/" className="btn">Back to today</Link>
        </div>
      </>
    );
  }

  const answered = log.length;
  const rightSoFar = answered > 0 ? log.filter((l) => l.correct).length : 0;
  const pctSoFar = answered > 0 ? Math.round((rightSoFar / answered) * 100) : null;

  const Card = mode === "flash" ? Flash : mode === "choice" ? Choice : mode === "cloze" ? Cloze : mode === "synant" ? SynAnt : Type;
  return (
    <>
      <div className="session-head">
        <button className="btn small ghost" onClick={onExit}>End session</button>
        <span className="muted">{idx + 1} of {queue.length}</span>
        {pctSoFar !== null && (
          <span className={`chip ${pctSoFar >= 70 ? "good" : pctSoFar >= 40 ? "" : "bad"}`}>
            {pctSoFar}% right ({rightSoFar}/{answered})
          </span>
        )}
        {isGame && <span className="chip">{points} pts</span>}
        {isGame && streak > 1 && <span className="chip">Streak {streak}</span>}
        {item.tries > 0 && <span className="chip">second look</span>}
      </div>
      <div className="meter thin" aria-hidden="true"><i style={{ width: `${(idx / queue.length) * 100}%` }} /></div>
      <Card key={`${idx}-${item.id}`} word={word} dir={item.dir} onDone={onDone} />
    </>
  );
}

/* ---------- setup ---------- */

export default function PracticePage() {
  const { ready, words } = useStore();
  const [chosen, setChosen] = useState<string[]>(() => DECKS.map((d) => d.id));
  const [mode, setMode] = useState<Mode>("flash");
  const [dir, setDir] = useState<DirSetting>("en-bn");
  const [source, setSource] = useState<Source>("due");
  const [order, setOrder] = useState<Order>("shuffled");
  const [ranges, setRanges] = useState<Record<string, Range>>({});
  const [tag, setTag] = useState("");
  const [count, setCount] = useState(20);
  const [items, setItems] = useState<Item[] | null>(null);
  const [run, setRun] = useState(0);
  const touchedSource = useRef(false);

  // The lists you ticked, in the usual order (GRE / IBA first, then 1000 Words, ...), each in its own list order.
  const groups: Group[] = DECKS.filter((d) => chosen.includes(d.id)).map((d) => ({
    id: d.id,
    label: d.label,
    words: words.filter((w) => deckOf(w) === d.id),
  }));
  const deckWords = groups.flatMap((g) => g.words);
  const now = Date.now();
  const dueCount = ready ? deckWords.filter((w) => isDue(w, now)).length : 0;
  useEffect(() => {
    if (ready && !touchedSource.current && dueCount === 0) setSource("all");
  }, [ready, dueCount]);

  if (!ready) return <p className="muted">Opening your notebook…</p>;

  const tags = Array.from(new Set(deckWords.flatMap((w) => w.tags))).sort();
  const extraFilter = mode === "cloze" ? hasClozeBlank : mode === "synant" ? hasSynAnt : undefined;
  const eligibleWords = eligible(deckWords, tag, extraFilter);
  const rangeOf = (id: string): Range => ranges[id] ?? DEFAULT_RANGE;
  const setRangeOf = (id: string, patch: Partial<Range>) =>
    setRanges((r) => ({ ...r, [id]: { ...(r[id] ?? DEFAULT_RANGE), ...patch } }));
  const rangeInfo = groups.map((g) => {
    const base = eligible(g.words, tag, extraFilter);
    return { id: g.id, label: g.label, total: base.length, picked: sliceRange(base, rangeOf(g.id)).length };
  });
  const available = source === "range" ? eligibleWords.length : pool(deckWords, source, tag, extraFilter).length;
  const planned = source === "range"
    ? rangeInfo.reduce((n, g) => n + g.picked, 0)
    : count > 0 ? Math.min(count, available) : available;
  const choiceOk = words.length >= 2;

  function toggleDeck(id: string) {
    setChosen((c) => (c.includes(id) ? (c.length > 1 ? c.filter((x) => x !== id) : c) : [...c, id]));
  }

  function start() {
    setItems(buildQueue(groups, ranges, source, tag, count, dir, extraFilter, order));
    setRun((r) => r + 1);
  }

  if (items) {
    return <Session key={run} initial={items} mode={mode} onExit={() => setItems(null)} onAgain={start} />;
  }

  const note: ReactNode =
    source === "range"
      ? planned === 0
        ? "That range has no eligible words. Adjust the numbers above."
        : `${rangeInfo.filter((g) => g.picked > 0).map((g) => `${g.label}: ${g.picked}`).join(" · ")} — ${planned} ${planned === 1 ? "word" : "words"}${order === "serial" ? ", in list order" : ", shuffled together"}.`
      : available === 0
        ? source === "due" && !tag
          ? "Nothing is due right now. Pick “All words” to practice anyway."
          : "No words match these choices."
        : `${planned} ${planned === 1 ? "word" : "words"} in this session${order === "serial" ? ", in list order" : ""}.`;

  return (
    <>
      <h1>Practice</h1>
      <p className="lede">Choose how you want to practice, then start.</p>

      <div className="setup">
        <fieldset className="seg">
          <legend>Word lists (tick one or more)</legend>
          <div>
            {DECKS.map((d) => {
              const n = words.filter((w) => deckOf(w) === d.id).length;
              return (
                <label key={d.id} className={n === 0 ? "off" : ""}>
                  <input type="checkbox" checked={chosen.includes(d.id)} disabled={n === 0} onChange={() => toggleDeck(d.id)} />
                  <span>{d.label} ({n})</span>
                </label>
              );
            })}
          </div>
        </fieldset>
        <Segmented<Mode>
          legend="Style"
          value={mode}
          onChange={setMode}
          options={[
            { value: "flash", label: "Flashcards" },
            { value: "choice", label: "Multiple choice", disabled: !choiceOk },
            { value: "type", label: "Type the answer" },
            { value: "cloze", label: "Fill in the blank" },
            { value: "synant", label: "Synonyms & Antonyms" },
            { value: "game", label: "Game (score points)" },
          ]}
        />
        <Segmented<DirSetting>
          legend="Direction"
          value={dir}
          onChange={setDir}
          options={[
            { value: "en-bn", label: "English to Bangla" },
            { value: "bn-en", label: "Bangla to English" },
            { value: "mixed", label: "Mixed" },
          ]}
        />
        <Segmented<Source>
          legend="Words"
          value={source}
          onChange={(v) => { touchedSource.current = true; setSource(v); }}
          options={[
            { value: "due", label: `Due (${pool(deckWords, "due", tag).length})` },
            { value: "all", label: "All" },
            { value: "new", label: "New" },
            { value: "weak", label: "Needs work" },
            { value: "starred", label: "Starred" },
            { value: "range", label: "Range" },
          ]}
        />
        {source === "range" ? (
          <>
            {groups.map((g) => {
              const info = rangeInfo.find((x) => x.id === g.id);
              const r = rangeOf(g.id);
              return (
                <div className="field" key={g.id}>
                  <label htmlFor={`range-from-${g.id}`}>{g.label}: word range (in list order)</label>
                  <div className="rangepick">
                    <input
                      id={`range-from-${g.id}`}
                      type="number"
                      min={1}
                      max={info?.total || 1}
                      value={r.from}
                      onChange={(e) => setRangeOf(g.id, { from: parseInt(e.target.value, 10) || 1 })}
                    />
                    <span>to</span>
                    <input
                      id={`range-to-${g.id}`}
                      type="number"
                      min={1}
                      max={info?.total || 1}
                      value={r.to}
                      aria-label={`${g.label}: last word`}
                      onChange={(e) => setRangeOf(g.id, { to: parseInt(e.target.value, 10) || 1 })}
                    />
                    <span className="muted">of {info?.total ?? 0}</span>
                  </div>
                </div>
              );
            })}
            <Segmented<Order>
              legend="Order"
              value={order}
              onChange={setOrder}
              options={[
                { value: "shuffled", label: "Shuffled" },
                { value: "serial", label: "Serial (list order)" },
              ]}
            />
          </>
        ) : (
          <>
            <div className="field">
              <label htmlFor="count">How many words</label>
              <div className="rangepick">
                <input
                  id="count"
                  type="number"
                  min={1}
                  max={available || 1}
                  value={count === 0 ? "" : count}
                  placeholder="All"
                  onChange={(e) => {
                    const v = e.target.value;
                    setCount(v === "" ? 0 : Math.max(1, parseInt(v, 10) || 1));
                  }}
                />
                <button type="button" className={`btn small ${count === 0 ? "primary" : ""}`} onClick={() => setCount(0)}>
                  All
                </button>
              </div>
            </div>
            <Segmented<Order>
              legend="Order"
              value={order}
              onChange={setOrder}
              options={[
                { value: "shuffled", label: "Shuffled" },
                { value: "serial", label: "Serial (list order)" },
              ]}
            />
          </>
        )}
        {tags.length > 0 && (
          <div className="field">
            <label htmlFor="tag">Only words tagged</label>
            <select id="tag" value={tag} onChange={(e) => setTag(e.target.value)}>
              <option value="">Any tag</option>
              {tags.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        )}
      </div>

      {(mode === "type" || mode === "game") && dir !== "bn-en" && (
        <p className="muted">Typing Bangla answers works best with a Bangla keyboard such as Avro or Bijoy.</p>
      )}
      {mode === "game" && (
        <p className="muted">Type the answer for each word. Correct answers score points, and a streak of correct answers earns a bonus.</p>
      )}
      {mode === "cloze" && (
        <p className="muted">You'll see every saved example sentence for the word, each with the word blanked out — pick the right word once from 4 options to fill them all. Direction doesn't apply here; only words with at least one usable example sentence are included.</p>
      )}
      {mode === "synant" && (
        <p className="muted">You'll be asked to type a synonym or an antonym for each word. Only words with at least one saved are included.</p>
      )}

      <p className="notice" role="status">{note}</p>
      <div className="actions">
        <button className="btn primary" onClick={start} disabled={planned === 0}>Start</button>
        {words.length === 0 && <Link href="/words" className="btn">Add words first</Link>}
      </div>
    </>
  );
}
PRACEOFcat > app/practice/page.tsx << 'PRACEOF'
"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useStore } from "@/lib/store";
import { isDue, isNew, isWeak } from "@/lib/srs";
import { DECKS, deckOf } from "@/lib/decks";
import { acceptedAnswers, findClozeBlank, firstGrapheme, normalize, shuffle } from "@/lib/utils";
import { SpeakButton } from "@/components/SpeakButton";
import type { Direction, Word } from "@/lib/types";

type Mode = "flash" | "choice" | "type" | "cloze" | "synant" | "game";
type DirSetting = Direction | "mixed";
type Source = "due" | "new" | "weak" | "starred" | "all" | "range";
type Order = "shuffled" | "serial";
type Item = { id: string; dir: Direction; tries: number };
type Range = { from: number; to: number };
type Group = { id: string; label: string; words: Word[] };

const DEFAULT_RANGE: Range = { from: 1, to: 20 };

const promptOf = (w: Word, d: Direction) => (d === "en-bn" ? w.english : w.bangla);
const answerOf = (w: Word, d: Direction) => (d === "en-bn" ? w.bangla : w.english);
const promptLang = (d: Direction) => (d === "en-bn" ? "en" : "bn");
const answerLang = (d: Direction) => (d === "en-bn" ? "bn" : "en");

const GAME_STREAK_CAP = 5;
const GAME_POINTS_BASE = 10;
const GAME_POINTS_PER_STREAK = 2;
const pointsFor = (streakBefore: number) => GAME_POINTS_BASE + Math.min(streakBefore, GAME_STREAK_CAP) * GAME_POINTS_PER_STREAK;

/**
 * All non-empty example sentences a word has, in order (simple, compound,
 * complex). Some saved words have all 3 sentences bundled into the single
 * `example` field (example2/example3 left empty) — when that's the only
 * field set, split it on sentence boundaries so each sentence is still
 * usable on its own.
 */
function examplesOf(w: Word): string[] {
  const raw = [w.example, w.example2, w.example3].filter((s): s is string => !!s && s.trim().length > 0);
  if (raw.length === 1) {
    const parts = raw[0].split(/(?<=[.!?;])\s+/).map((s) => s.trim()).filter(Boolean);
    if (parts.length > 1) return parts.slice(0, 3);
  }
  return raw;
}

function hasClozeBlank(w: Word) {
  return examplesOf(w).some((ex) => findClozeBlank(ex, w.english));
}

function hasSynAnt(w: Word) {
  return w.synonyms.length > 0 || w.antonyms.length > 0;
}

function eligible(words: Word[], tag: string, extra?: (w: Word) => boolean) {
  return words.filter((w) => {
    if (tag && !w.tags.includes(tag)) return false;
    if (extra && !extra(w)) return false;
    return true;
  });
}

function pool(words: Word[], source: Source, tag: string, extra?: (w: Word) => boolean) {
  const now = Date.now();
  return eligible(words, tag, extra).filter((w) => {
    switch (source) {
      case "due": return isDue(w, now);
      case "new": return isNew(w);
      case "weak": return isWeak(w);
      case "starred": return w.starred;
      default: return true; // "all" and "range" (range is sliced per list)
    }
  });
}

/** The part of a list a range picks: positions from..to, clamped to what is available. */
function sliceRange(base: Word[], r: Range) {
  if (base.length === 0) return [];
  const from = Math.max(1, Math.min(r.from || 1, base.length));
  const to = Math.max(from, Math.min(r.to || from, base.length));
  return base.slice(from - 1, to);
}

function buildQueue(
  groups: Group[],
  ranges: Record<string, Range>,
  source: Source,
  tag: string,
  count: number,
  dir: DirSetting,
  extra: ((w: Word) => boolean) | undefined,
  order: Order,
): Item[] {
  let list: Word[];
  if (source === "range") {
    // Each chosen list contributes its own range, kept in list order (first list first).
    list = groups.flatMap((g) => sliceRange(eligible(g.words, tag, extra), ranges[g.id] ?? DEFAULT_RANGE));
    if (order === "shuffled") list = shuffle(list);
  } else {
    list = pool(groups.flatMap((g) => g.words), source, tag, extra);
    if (order === "shuffled") list = shuffle(list);
    if (count > 0) list = list.slice(0, count);
  }
  return list.map((w) => ({
    id: w.id,
    dir: dir === "mixed" ? (Math.random() < 0.5 ? "en-bn" : "bn-en") : dir,
    tries: 0,
  }));
}

/* ---------- small pieces ---------- */

function Segmented<T extends string | number>({ legend, value, onChange, options }: {
  legend: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; disabled?: boolean }[];
}) {
  return (
    <fieldset className="seg">
      <legend>{legend}</legend>
      <div>
        {options.map((o) => (
          <label key={String(o.value)} className={o.disabled ? "off" : ""}>
            <input type="radio" name={legend} checked={value === o.value} disabled={o.disabled} onChange={() => onChange(o.value)} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Prompt({ word, dir }: { word: Word; dir: Direction }) {
  return (
    <>
      <p className="prompt" lang={promptLang(dir)}>{promptOf(word, dir)}</p>
      {word.pos && dir === "en-bn" && <p className="muted pos-line">{word.pos}</p>}
      {dir === "en-bn" && <SpeakButton text={word.english} />}
    </>
  );
}

function Example({ word }: { word: Word }) {
  return word.example ? <p className="muted example">{word.example}</p> : null;
}

type CardProps = { word: Word; dir: Direction; onDone: (correct: boolean) => void };

/* ---------- flashcards ---------- */

function Flash({ word, dir, onDone }: CardProps) {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const onControl = (e.target as HTMLElement).closest("button,input,textarea,select");
      if (!shown) {
        if ((e.key === " " || e.key === "Enter") && !onControl) { e.preventDefault(); setShown(true); }
      } else {
        if (e.key === "ArrowLeft" || e.key === "1") onDone(false);
        if (e.key === "ArrowRight" || e.key === "2") onDone(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, onDone]);

  return (
    <>
      <div className="card">
        <Prompt word={word} dir={dir} />
        {shown && (
          <div className="answer">
            <p lang={answerLang(dir)}>{answerOf(word, dir)}</p>
            <Example word={word} />
            {dir === "bn-en" && <SpeakButton text={word.english} />}
          </div>
        )}
      </div>
      <div className="actions">
        {!shown ? (
          <button className="btn primary" onClick={() => setShown(true)}>Show answer <kbd>Space</kbd></button>
        ) : (
          <>
            <button className="btn bad" onClick={() => onDone(false)}>Missed it <kbd>←</kbd></button>
            <button className="btn good" onClick={() => onDone(true)}>Got it <kbd>→</kbd></button>
          </>
        )}
      </div>
    </>
  );
}

/* ---------- multiple choice ---------- */

function Choice({ word, dir, onDone }: CardProps) {
  const { words } = useStore();
  const answer = answerOf(word, dir);
  const options = useMemo(() => {
    const others = shuffle(words.filter((w) => w.id !== word.id && answerOf(w, dir) !== answer).map((w) => answerOf(w, dir)));
    return shuffle([answer, ...Array.from(new Set(others)).slice(0, 3)]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [word.id, dir]);
  const [picked, setPicked] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (picked === null) {
        const n = parseInt(e.key, 10);
        if (n >= 1 && n <= options.length) setPicked(options[n - 1]);
      } else if ((e.key === "Enter" || e.key === " ") && !(e.target as HTMLElement).closest("button")) {
        e.preventDefault();
        onDone(picked === answer);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picked, options, answer, onDone]);

  return (
    <>
      <div className="card compact">
        <Prompt word={word} dir={dir} />
      </div>
      <div className="options" role="group" aria-label="Choose the meaning">
        {options.map((o, i) => {
          const state = picked === null ? "" : o === answer ? "good" : o === picked ? "bad" : "dim";
          return (
            <button key={o} className={`opt ${state}`} lang={answerLang(dir)} disabled={picked !== null} onClick={() => setPicked(o)}>
              <kbd>{i + 1}</kbd>
              {o}
            </button>
          );
        })}
      </div>
      {picked !== null && (
        <>
          <p className={`verdict ${picked === answer ? "good" : "bad"}`} role="status">
            {picked === answer ? "Correct." : "Not quite."}
          </p>
          <Example word={word} />
          <div className="actions">
            <button className="btn primary" autoFocus onClick={() => onDone(picked === answer)}>Next <kbd>Enter</kbd></button>
          </div>
        </>
      )}
    </>
  );
}

/* ---------- typing ---------- */

function Type({ word, dir, onDone }: CardProps) {
  const answer = answerOf(word, dir);
  const [value, setValue] = useState("");
  const [result, setResult] = useState<boolean | null>(null);
  const [hint, setHint] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function check() {
    if (!value.trim()) return;
    setResult(acceptedAnswers(answer).includes(normalize(value)));
  }

  return (
    <>
      <div className="card compact">
        <Prompt word={word} dir={dir} />
      </div>
      <div className="typebox">
        <label htmlFor="typed">Type the {dir === "en-bn" ? "Bangla" : "English"} meaning</label>
        <input
          id="typed"
          ref={inputRef}
          autoFocus
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          lang={answerLang(dir)}
          value={value}
          readOnly={result !== null}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (result === null) check();
            else onDone(result);
          }}
        />
        {result === null && hint && <p className="muted">Starts with <b lang={answerLang(dir)}>{firstGrapheme(answer)}</b></p>}
      </div>
      {result === null ? (
        <div className="actions">
          <button className="btn primary" onClick={check} disabled={!value.trim()}>Check <kbd>Enter</kbd></button>
          <button className="btn" onClick={() => setHint(true)} disabled={hint}>Hint</button>
          <button className="btn ghost" onClick={() => setResult(false)}>I don’t know</button>
        </div>
      ) : (
        <>
          <p className={`verdict ${result ? "good" : "bad"}`} role="status">
            {result ? "Correct." : <>Not quite. The answer is <b lang={answerLang(dir)}>{answer}</b></>}
          </p>
          <Example word={word} />
          <div className="actions">
            <button className="btn primary" onClick={() => onDone(result)}>Next <kbd>Enter</kbd></button>
            {!result && value.trim() && (
              <button className="btn" onClick={() => setResult(true)}>Count as correct</button>
            )}
          </div>
        </>
      )}
    </>
  );
}

/* ---------- fill in the blank: all example sentences, answered by 4-option pick ---------- */

function Cloze({ word, onDone }: CardProps) {
  const { words } = useStore();

  const blanks = useMemo(() => {
    return examplesOf(word)
      .map((ex) => findClozeBlank(ex, word.english))
      .filter((b): b is NonNullable<typeof b> => !!b);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [word.id]);

  const options = useMemo(() => {
    const correct = word.english;
    const others = shuffle(
      words
        .filter((w) => w.id !== word.id && normalize(w.english) !== normalize(correct))
        .map((w) => w.english),
    );
    return shuffle([correct, ...Array.from(new Set(others)).slice(0, 3)]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [word.id]);

  const [picked, setPicked] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (blanks.length === 0) return;
      if (picked === null) {
        const n = parseInt(e.key, 10);
        if (n >= 1 && n <= options.length) setPicked(options[n - 1]);
      } else if ((e.key === "Enter" || e.key === " ") && !(e.target as HTMLElement).closest("button")) {
        e.preventDefault();
        onDone(normalize(picked) === normalize(word.english));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picked, options, blanks.length, word.english, onDone]);

  if (blanks.length === 0) {
    return (
      <>
        <div className="card compact">
          <p className="prompt" lang="bn">{word.bangla}</p>
          <p className="muted pos-line">No usable example sentence for this word.</p>
        </div>
        <div className="actions">
          <button className="btn primary" onClick={() => onDone(false)}>Skip <kbd>Enter</kbd></button>
        </div>
      </>
    );
  }

  const correct = picked !== null && normalize(picked) === normalize(word.english);

  return (
    <>
      <div className="card compact">
        {word.pos && <p className="muted pos-line">{word.pos}</p>}
        {blanks.map((b, i) => (
          <p key={i} className="prompt cloze-sentence" lang="en">
            {b.before}
            <span className="cloze-gap">{picked === null ? "_____" : word.english}</span>
            {b.after}
          </p>
        ))}
      </div>
      <div className="options" role="group" aria-label="Choose the missing word">
        {options.map((o, i) => {
          const state = picked === null ? "" : normalize(o) === normalize(word.english) ? "good" : o === picked ? "bad" : "dim";
          return (
            <button key={o} className={`opt ${state}`} lang="en" disabled={picked !== null} onClick={() => setPicked(o)}>
              <kbd>{i + 1}</kbd>
              {o}
            </button>
          );
        })}
      </div>
      {picked !== null && (
        <>
          <p className={`verdict ${correct ? "good" : "bad"}`} role="status">
            {correct ? "Correct." : "Not quite."} <b lang="bn">{word.bangla}</b>
          </p>
          <SpeakButton text={word.english} />
          <div className="actions">
            <button className="btn primary" autoFocus onClick={() => onDone(correct)}>Next <kbd>Enter</kbd></button>
          </div>
        </>
      )}
    </>
  );
}

/* ---------- synonyms & antonyms ---------- */

function SynAnt({ word, onDone }: CardProps) {
  const relation = useMemo(() => {
    const hasSyn = word.synonyms.length > 0;
    const hasAnt = word.antonyms.length > 0;
    if (hasSyn && hasAnt) return Math.random() < 0.5 ? "synonym" : "antonym";
    return hasSyn ? "synonym" : "antonym";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [word.id]);
  const answers = relation === "synonym" ? word.synonyms : word.antonyms;
  const normAnswers = useMemo(() => answers.map((a) => normalize(a)), [answers]);
  const [value, setValue] = useState("");
  const [result, setResult] = useState<boolean | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  function check() {
    if (!value.trim()) return;
    setResult(normAnswers.includes(normalize(value)));
  }

  if (answers.length === 0) {
    return (
      <>
        <div className="card compact">
          <p className="prompt" lang="en">{word.english}</p>
          <p className="muted pos-line">No synonyms or antonyms saved for this word.</p>
        </div>
        <div className="actions">
          <button className="btn primary" onClick={() => onDone(false)}>Skip <kbd>Enter</kbd></button>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="card compact">
        <p className="prompt" lang="en">{word.english}</p>
        <p className="muted pos-line">
          {word.bangla}
          {word.pos ? ` · ${word.pos}` : ""}
        </p>
        <SpeakButton text={word.english} />
      </div>
      <div className="typebox">
        <label htmlFor="synant-typed">Type a {relation}</label>
        <input
          id="synant-typed"
          ref={inputRef}
          autoFocus
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          lang="en"
          value={value}
          readOnly={result !== null}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (result === null) check();
            else onDone(result);
          }}
        />
      </div>
      {result === null ? (
        <div className="actions">
          <button className="btn primary" onClick={check} disabled={!value.trim()}>Check <kbd>Enter</kbd></button>
          <button className="btn ghost" onClick={() => setResult(false)}>I don’t know</button>
        </div>
      ) : (
        <>
          <p className={`verdict ${result ? "good" : "bad"}`} role="status">
            {result ? "Correct." : <>Not quite. Accepted: <b lang="en">{answers.join(", ")}</b></>}
          </p>
          <div className="actions">
            <button className="btn primary" onClick={() => onDone(result)}>Next <kbd>Enter</kbd></button>
            {!result && value.trim() && (
              <button className="btn" onClick={() => setResult(true)}>Count as correct</button>
            )}
          </div>
        </>
      )}
    </>
  );
}

/* ---------- a session ---------- */

function Session({ initial, mode, onExit, onAgain }: { initial: Item[]; mode: Mode; onExit: () => void; onAgain: () => void }) {
  const { words, recordAnswer, recordGameResult, gameResults } = useStore();
  const [queue, setQueue] = useState<Item[]>(initial);
  const [idx, setIdx] = useState(0);
  const [log, setLog] = useState<{ id: string; correct: boolean }[]>([]);
  const [points, setPoints] = useState(0);
  const [streak, setStreak] = useState(0);
  const bestStreakRef = useRef(0);
  const recordedRef = useRef(false);
  const byId = useMemo(() => new Map(words.map((w) => [w.id, w])), [words]);

  const item = queue[idx];
  const word = item ? byId.get(item.id) : undefined;
  const finished = idx >= queue.length;
  const isGame = mode === "game";

  function onDone(correct: boolean) {
    if (!item) return;
    if (item.tries === 0) {
      recordAnswer(item.id, correct);
      setLog((l) => [...l, { id: item.id, correct }]);
      if (isGame) {
        const gained = correct ? pointsFor(streak) : 0;
        setPoints((p) => p + gained);
        setStreak((s) => {
          const next = correct ? s + 1 : 0;
          bestStreakRef.current = Math.max(bestStreakRef.current, next);
          return next;
        });
      }
    }
    if (!correct && item.tries < 2) setQueue((q) => [...q, { ...item, tries: item.tries + 1 }]);
    setIdx((i) => i + 1);
  }

  if (finished || !word) {
    const right = log.filter((l) => l.correct).length;
    const missed = log.filter((l) => !l.correct).map((l) => byId.get(l.id)).filter((w): w is Word => !!w);

    if (isGame && log.length > 0 && !recordedRef.current) {
      recordedRef.current = true;
      recordGameResult({ total: log.length, correct: right, points, bestStreak: bestStreakRef.current });
    }
    const previousBest = isGame
      ? gameResults.filter((r) => r.total === log.length).reduce<number>((m, r) => Math.max(m, r.points), 0)
      : 0;
    const isNewBest = isGame && log.length > 0 && points >= previousBest;

    return (
      <>
        <h1>{isGame ? "Test complete" : "Session complete"}</h1>
        <p className="lede">
          {log.length === 0
            ? "No answers this time."
            : isGame
              ? <>{right} of {log.length} correct ({Math.round((right / log.length) * 100)}%) — {points} points{isNewBest && <span className="chip"> New best</span>}</>
              : `${right} of ${log.length} right on the first try (${Math.round((right / log.length) * 100)}%).`}
        </p>
        {missed.length > 0 && (
          <section className="block">
            <h2>To look at again</h2>
            <ul className="missed">
              {missed.map((w) => (
                <li key={w.id}>
                  <span>{w.english}</span>
                  <span lang="bn">{w.bangla}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className="actions">
          <button className="btn primary" onClick={onAgain}>{isGame ? "Play again" : "Practice again"}</button>
          <button className="btn" onClick={onExit}>Change settings</button>
          <Link href="/" className="btn">Back to today</Link>
        </div>
      </>
    );
  }

  const answered = log.length;
  const rightSoFar = answered > 0 ? log.filter((l) => l.correct).length : 0;
  const pctSoFar = answered > 0 ? Math.round((rightSoFar / answered) * 100) : null;

  const Card = mode === "flash" ? Flash : mode === "choice" ? Choice : mode === "cloze" ? Cloze : mode === "synant" ? SynAnt : Type;
  return (
    <>
      <div className="session-head">
        <button className="btn small ghost" onClick={onExit}>End session</button>
        <span className="muted">{idx + 1} of {queue.length}</span>
        {pctSoFar !== null && (
          <span className={`chip ${pctSoFar >= 70 ? "good" : pctSoFar >= 40 ? "" : "bad"}`}>
            {pctSoFar}% right ({rightSoFar}/{answered})
          </span>
        )}
        {isGame && <span className="chip">{points} pts</span>}
        {isGame && streak > 1 && <span className="chip">Streak {streak}</span>}
        {item.tries > 0 && <span className="chip">second look</span>}
      </div>
      <div className="meter thin" aria-hidden="true"><i style={{ width: `${(idx / queue.length) * 100}%` }} /></div>
      <Card key={`${idx}-${item.id}`} word={word} dir={item.dir} onDone={onDone} />
    </>
  );
}

/* ---------- setup ---------- */

export default function PracticePage() {
  const { ready, words } = useStore();
  const [chosen, setChosen] = useState<string[]>(() => DECKS.map((d) => d.id));
  const [mode, setMode] = useState<Mode>("flash");
  const [dir, setDir] = useState<DirSetting>("en-bn");
  const [source, setSource] = useState<Source>("due");
  const [order, setOrder] = useState<Order>("shuffled");
  const [ranges, setRanges] = useState<Record<string, Range>>({});
  const [tag, setTag] = useState("");
  const [count, setCount] = useState(20);
  const [items, setItems] = useState<Item[] | null>(null);
  const [run, setRun] = useState(0);
  const touchedSource = useRef(false);

  // The lists you ticked, in the usual order (GRE / IBA first, then 1000 Words, ...), each in its own list order.
  const groups: Group[] = DECKS.filter((d) => chosen.includes(d.id)).map((d) => ({
    id: d.id,
    label: d.label,
    words: words.filter((w) => deckOf(w) === d.id),
  }));
  const deckWords = groups.flatMap((g) => g.words);
  const now = Date.now();
  const dueCount = ready ? deckWords.filter((w) => isDue(w, now)).length : 0;
  useEffect(() => {
    if (ready && !touchedSource.current && dueCount === 0) setSource("all");
  }, [ready, dueCount]);

  if (!ready) return <p className="muted">Opening your notebook…</p>;

  const tags = Array.from(new Set(deckWords.flatMap((w) => w.tags))).sort();
  const extraFilter = mode === "cloze" ? hasClozeBlank : mode === "synant" ? hasSynAnt : undefined;
  const eligibleWords = eligible(deckWords, tag, extraFilter);
  const rangeOf = (id: string): Range => ranges[id] ?? DEFAULT_RANGE;
  const setRangeOf = (id: string, patch: Partial<Range>) =>
    setRanges((r) => ({ ...r, [id]: { ...(r[id] ?? DEFAULT_RANGE), ...patch } }));
  const rangeInfo = groups.map((g) => {
    const base = eligible(g.words, tag, extraFilter);
    return { id: g.id, label: g.label, total: base.length, picked: sliceRange(base, rangeOf(g.id)).length };
  });
  const available = source === "range" ? eligibleWords.length : pool(deckWords, source, tag, extraFilter).length;
  const planned = source === "range"
    ? rangeInfo.reduce((n, g) => n + g.picked, 0)
    : count > 0 ? Math.min(count, available) : available;
  const choiceOk = words.length >= 2;

  function toggleDeck(id: string) {
    setChosen((c) => (c.includes(id) ? (c.length > 1 ? c.filter((x) => x !== id) : c) : [...c, id]));
  }

  function start() {
    setItems(buildQueue(groups, ranges, source, tag, count, dir, extraFilter, order));
    setRun((r) => r + 1);
  }

  if (items) {
    return <Session key={run} initial={items} mode={mode} onExit={() => setItems(null)} onAgain={start} />;
  }

  const note: ReactNode =
    source === "range"
      ? planned === 0
        ? "That range has no eligible words. Adjust the numbers above."
        : `${rangeInfo.filter((g) => g.picked > 0).map((g) => `${g.label}: ${g.picked}`).join(" · ")} — ${planned} ${planned === 1 ? "word" : "words"}${order === "serial" ? ", in list order" : ", shuffled together"}.`
      : available === 0
        ? source === "due" && !tag
          ? "Nothing is due right now. Pick “All words” to practice anyway."
          : "No words match these choices."
        : `${planned} ${planned === 1 ? "word" : "words"} in this session${order === "serial" ? ", in list order" : ""}.`;

  return (
    <>
      <h1>Practice</h1>
      <p className="lede">Choose how you want to practice, then start.</p>

      <div className="setup">
        <fieldset className="seg">
          <legend>Word lists (tick one or more)</legend>
          <div>
            {DECKS.map((d) => {
              const n = words.filter((w) => deckOf(w) === d.id).length;
              return (
                <label key={d.id} className={n === 0 ? "off" : ""}>
                  <input type="checkbox" checked={chosen.includes(d.id)} disabled={n === 0} onChange={() => toggleDeck(d.id)} />
                  <span>{d.label} ({n})</span>
                </label>
              );
            })}
          </div>
        </fieldset>
        <Segmented<Mode>
          legend="Style"
          value={mode}
          onChange={setMode}
          options={[
            { value: "flash", label: "Flashcards" },
            { value: "choice", label: "Multiple choice", disabled: !choiceOk },
            { value: "type", label: "Type the answer" },
            { value: "cloze", label: "Fill in the blank" },
            { value: "synant", label: "Synonyms & Antonyms" },
            { value: "game", label: "Game (score points)" },
          ]}
        />
        <Segmented<DirSetting>
          legend="Direction"
          value={dir}
          onChange={setDir}
          options={[
            { value: "en-bn", label: "English to Bangla" },
            { value: "bn-en", label: "Bangla to English" },
            { value: "mixed", label: "Mixed" },
          ]}
        />
        <Segmented<Source>
          legend="Words"
          value={source}
          onChange={(v) => { touchedSource.current = true; setSource(v); }}
          options={[
            { value: "due", label: `Due (${pool(deckWords, "due", tag).length})` },
            { value: "all", label: "All" },
            { value: "new", label: "New" },
            { value: "weak", label: "Needs work" },
            { value: "starred", label: "Starred" },
            { value: "range", label: "Range" },
          ]}
        />
        {source === "range" ? (
          <>
            {groups.map((g) => {
              const info = rangeInfo.find((x) => x.id === g.id);
              const r = rangeOf(g.id);
              return (
                <div className="field" key={g.id}>
                  <label htmlFor={`range-from-${g.id}`}>{g.label}: word range (in list order)</label>
                  <div className="rangepick">
                    <input
                      id={`range-from-${g.id}`}
                      type="number"
                      min={1}
                      max={info?.total || 1}
                      value={r.from}
                      onChange={(e) => setRangeOf(g.id, { from: parseInt(e.target.value, 10) || 1 })}
                    />
                    <span>to</span>
                    <input
                      id={`range-to-${g.id}`}
                      type="number"
                      min={1}
                      max={info?.total || 1}
                      value={r.to}
                      aria-label={`${g.label}: last word`}
                      onChange={(e) => setRangeOf(g.id, { to: parseInt(e.target.value, 10) || 1 })}
                    />
                    <span className="muted">of {info?.total ?? 0}</span>
                  </div>
                </div>
              );
            })}
            <Segmented<Order>
              legend="Order"
              value={order}
              onChange={setOrder}
              options={[
                { value: "shuffled", label: "Shuffled" },
                { value: "serial", label: "Serial (list order)" },
              ]}
            />
          </>
        ) : (
          <>
            <div className="field">
              <label htmlFor="count">How many words</label>
              <div className="rangepick">
                <input
                  id="count"
                  type="number"
                  min={1}
                  max={available || 1}
                  value={count === 0 ? "" : count}
                  placeholder="All"
                  onChange={(e) => {
                    const v = e.target.value;
                    setCount(v === "" ? 0 : Math.max(1, parseInt(v, 10) || 1));
                  }}
                />
                <button type="button" className={`btn small ${count === 0 ? "primary" : ""}`} onClick={() => setCount(0)}>
                  All
                </button>
              </div>
            </div>
            <Segmented<Order>
              legend="Order"
              value={order}
              onChange={setOrder}
              options={[
                { value: "shuffled", label: "Shuffled" },
                { value: "serial", label: "Serial (list order)" },
              ]}
            />
          </>
        )}
        {tags.length > 0 && (
          <div className="field">
            <label htmlFor="tag">Only words tagged</label>
            <select id="tag" value={tag} onChange={(e) => setTag(e.target.value)}>
              <option value="">Any tag</option>
              {tags.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        )}
      </div>

      {(mode === "type" || mode === "game") && dir !== "bn-en" && (
        <p className="muted">Typing Bangla answers works best with a Bangla keyboard such as Avro or Bijoy.</p>
      )}
      {mode === "game" && (
        <p className="muted">Type the answer for each word. Correct answers score points, and a streak of correct answers earns a bonus.</p>
      )}
      {mode === "cloze" && (
        <p className="muted">You'll see every saved example sentence for the word, each with the word blanked out — pick the right word once from 4 options to fill them all. Direction doesn't apply here; only words with at least one usable example sentence are included.</p>
      )}
      {mode === "synant" && (
        <p className="muted">You'll be asked to type a synonym or an antonym for each word. Only words with at least one saved are included.</p>
      )}

      <p className="notice" role="status">{note}</p>
      <div className="actions">
        <button className="btn primary" onClick={start} disabled={planned === 0}>Start</button>
        {words.length === 0 && <Link href="/words" className="btn">Add words first</Link>}
      </div>
    </>
  );
}
