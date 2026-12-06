"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { COLLOCATIONS, CONNECTORS, SENTENCE_UPGRADES, WORD_ALTERNATIVES } from "@/lib/writing-seed";
import type { ConnectorCategory } from "@/lib/writing-types";
import { normalize, shuffle, uid } from "@/lib/utils";

type Entry = { id: string; title: string; text: string; createdAt: number; updatedAt: number };

/** One problem found by LanguageTool (https://languagetool.org). */
type LTMatch = {
  message: string;
  offset: number;
  length: number;
  replacements: { value: string }[];
  rule: { id: string; issueType?: string; category?: { id: string } };
};

type Kind = "spelling" | "grammar" | "style";
type CheckState = { status: "idle" | "checking" | "done" | "error"; text: string; matches: LTMatch[]; message: string };

const EMPTY_CHECK: CheckState = { status: "idle", text: "", matches: [], message: "" };

const KEY = "shobdo-khata:my-writing";
const DRAFT_KEY = "shobdo-khata:my-writing-draft";
const PREFS_KEY = "shobdo-khata:my-writing-prefs";
const ATTEMPTS_KEY = "shobdo-khata:writing-attempts";

const API = "https://api.languagetool.org/v2/check";
const MAX_CHARS = 15000;
const DEBOUNCE_MS = 1500;

const LANGS = [
  { code: "en-US", label: "English (US)" },
  { code: "en-GB", label: "English (UK)" },
  { code: "en-AU", label: "English (Australia)" },
  { code: "en-CA", label: "English (Canada)" },
];

const KIND_COLOR: Record<Kind, string> = {
  spelling: "var(--bad)",
  grammar: "#4f8ef7",
  style: "#d19a00",
};

const wordCount = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);

function kindOf(m: LTMatch): Kind {
  const type = m.rule.issueType;
  const cat = m.rule.category?.id;
  if (type === "misspelling" || cat === "TYPOS") return "spelling";
  if (type === "style" || cat === "STYLE" || cat === "REDUNDANCY" || cat === "PLAIN_ENGLISH") return "style";
  return "grammar";
}

/** The checked text with each problem underlined (read-only; the editor itself stays plain). */
function Highlighted({ text, matches }: { text: string; matches: LTMatch[] }) {
  const parts: ReactNode[] = [];
  let pos = 0;
  [...matches]
    .sort((a, b) => a.offset - b.offset)
    .forEach((m, i) => {
      if (m.offset < pos) return; // skip overlaps
      if (m.offset > pos) parts.push(text.slice(pos, m.offset));
      parts.push(
        <mark
          key={i}
          title={m.message}
          style={{
            background: "transparent",
            color: "inherit",
            textDecoration: "underline wavy",
            textDecorationColor: KIND_COLOR[kindOf(m)],
            textUnderlineOffset: 4,
          }}
        >
          {text.slice(m.offset, m.offset + m.length)}
        </mark>,
      );
      pos = m.offset + m.length;
    });
  parts.push(text.slice(pos));
  return <p className="passage-text" style={{ whiteSpace: "pre-wrap", margin: "12px 0" }}>{parts}</p>;
}

/* ================= sidebar: writing tools ================= */

type InsertFn = (snippet: string) => void;
type SideTab = "connectors" | "upgrades" | "collocations" | "quiz" | "rewrite";

const SIDE_TABS: { id: SideTab; label: string }[] = [
  { id: "connectors", label: "Connectors" },
  { id: "upgrades", label: "Word upgrades" },
  { id: "collocations", label: "Collocations" },
  { id: "quiz", label: "Quiz" },
  { id: "rewrite", label: "Sentence upgrade" },
];

const CATEGORY_LABEL: Record<ConnectorCategory, string> = {
  adding: "Adding information",
  contrast: "Showing contrast",
  reason: "Giving reasons",
  result: "Showing results",
  example: "Giving examples",
  opinion: "Giving an opinion",
  emphasis: "Emphasising",
  sequence: "Sequencing",
  concluding: "Concluding",
};

const smallMuted = { fontSize: 13, margin: "4px 0 0" } as const;

function Hint({ children }: { children: ReactNode }) {
  return <p className="muted" style={{ fontSize: 13, margin: "0 0 10px" }}>{children}</p>;
}

function ConnectorsTool({ onInsert }: { onInsert: InsertFn }) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<ConnectorCategory | "all">("all");
  const needle = normalize(q);
  const shown = CONNECTORS.filter(
    (c) =>
      (cat === "all" || c.category === cat) &&
      (!needle ||
        normalize(c.word).includes(needle) ||
        c.alternatives.some((a) => normalize(a).includes(needle)) ||
        normalize(c.example).includes(needle)),
  );
  const categories = Object.keys(CATEGORY_LABEL) as ConnectorCategory[];

  return (
    <div>
      <Hint>Tap a word to put it into your writing at the cursor.</Hint>
      <div className="field" style={{ marginBottom: 8 }}>
        <label htmlFor="sb-conn-q">Search</label>
        <input id="sb-conn-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. however" />
      </div>
      <div className="field" style={{ marginBottom: 8 }}>
        <label htmlFor="sb-conn-cat">Type</label>
        <select id="sb-conn-cat" value={cat} onChange={(e) => setCat(e.target.value as ConnectorCategory | "all")}>
          <option value="all">All types</option>
          {categories.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
        </select>
      </div>
      {shown.length === 0 && <p className="empty">No connectors match.</p>}
      {categories.map((c) => {
        const group = shown.filter((x) => x.category === c);
        if (group.length === 0) return null;
        return (
          <div key={c}>
            <p className="muted" style={{ fontSize: 13, fontWeight: 600, margin: "12px 0 6px" }}>{CATEGORY_LABEL[c]}</p>
            {group.map((x) => (
              <div key={x.id} style={{ borderTop: "1px solid var(--rule)", padding: "8px 0" }}>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  <button type="button" className="btn small" onClick={() => onInsert(x.word)}>{x.word}</button>
                  {x.alternatives.map((a) => (
                    <button key={a} type="button" className="btn small ghost" onClick={() => onInsert(a)}>{a}</button>
                  ))}
                </div>
                <p className="muted" style={smallMuted}>{x.example}</p>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function UpgradesTool({ onInsert }: { onInsert: InsertFn }) {
  const [q, setQ] = useState("");
  const needle = normalize(q);
  const shown = WORD_ALTERNATIVES.filter(
    (w) => !needle || normalize(w.common).includes(needle) || w.alternatives.some((a) => normalize(a).includes(needle)),
  );

  return (
    <div>
      <Hint>Plain word, then stronger options. Check the meaning still fits before you use one.</Hint>
      <div className="field" style={{ marginBottom: 8 }}>
        <label htmlFor="sb-alt-q">Search</label>
        <input id="sb-alt-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. big" />
      </div>
      {shown.length === 0 && <p className="empty">No words match.</p>}
      {shown.map((w) => (
        <div key={w.id} style={{ borderTop: "1px solid var(--rule)", padding: "8px 0" }}>
          <p style={{ margin: "0 0 6px", fontWeight: 600 }}>{w.common}</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {w.alternatives.map((a) => (
              <button key={a} type="button" className="btn small" onClick={() => onInsert(a)}>{a}</button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function CollocationsTool({ onInsert }: { onInsert: InsertFn }) {
  const [q, setQ] = useState("");
  const needle = normalize(q);
  const shown = COLLOCATIONS.filter(
    (c) => !needle || normalize(c.phrase).includes(needle) || normalize(c.meaning).includes(needle),
  );

  return (
    <div>
      <Hint>Words that naturally go together. Tap a phrase to insert it.</Hint>
      <div className="field" style={{ marginBottom: 8 }}>
        <label htmlFor="sb-col-q">Search</label>
        <input id="sb-col-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. impact" />
      </div>
      {shown.length === 0 && <p className="empty">No phrases match.</p>}
      {shown.map((c) => (
        <div key={c.id} style={{ borderTop: "1px solid var(--rule)", padding: "8px 0" }}>
          <button type="button" className="btn small" onClick={() => onInsert(c.phrase)}>{c.phrase}</button>
          <p className="muted" style={smallMuted}>{c.meaning}</p>
          <p className="muted" style={smallMuted}>{c.example}</p>
        </div>
      ))}
    </div>
  );
}

type QuizKind = "collocations" | "connectors";
type QuizItem = { id: string; answer: string; before: string; after: string };

function blankPhrase(sentence: string, phrase: string) {
  const i = sentence.toLowerCase().indexOf(phrase.toLowerCase());
  if (i < 0) return null;
  return { before: sentence.slice(0, i), after: sentence.slice(i + phrase.length) };
}

function buildQuiz(kind: QuizKind, count: number): QuizItem[] {
  const source =
    kind === "collocations"
      ? COLLOCATIONS.map((c) => ({ id: c.id, answer: c.phrase, sentence: c.example }))
      : CONNECTORS.map((c) => ({ id: c.id, answer: c.word, sentence: c.example }));
  const items: QuizItem[] = [];
  for (const s of shuffle(source)) {
    const b = blankPhrase(s.sentence, s.answer);
    if (!b) continue;
    items.push({ id: s.id, answer: s.answer, ...b });
    if (items.length >= count) break;
  }
  return items;
}

function QuizTool() {
  const [kind, setKind] = useState<QuizKind>("collocations");
  const [items, setItems] = useState<QuizItem[]>([]);
  const [bank, setBank] = useState<string[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState(false);

  function build() {
    const next = buildQuiz(kind, 5);
    setItems(next);
    setBank(shuffle(next.map((i) => i.answer)));
    setAnswers({});
    setChecked(false);
  }

  useEffect(() => {
    build();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);

  const isRight = (i: QuizItem) => normalize(answers[i.id] ?? "") === normalize(i.answer);
  const right = items.filter(isRight).length;
  const pct = items.length ? Math.round((right / items.length) * 100) : 0;

  return (
    <div>
      <Hint>Fill each gap with an item from the word bank.</Hint>
      <div className="leveltabs" style={{ flexWrap: "wrap", margin: "0 0 10px" }}>
        <button type="button" className="leveltab" style={{ padding: "4px 12px", fontSize: 13.5 }} aria-selected={kind === "collocations"} onClick={() => setKind("collocations")}>Collocations</button>
        <button type="button" className="leveltab" style={{ padding: "4px 12px", fontSize: 13.5 }} aria-selected={kind === "connectors"} onClick={() => setKind("connectors")}>Connectors</button>
      </div>
      <p className="chips" style={{ marginTop: 0 }}>
        {bank.map((b) => <span className="chip" key={b}>{b}</span>)}
      </p>
      {items.map((it, n) => {
        const ok = isRight(it);
        return (
          <div key={it.id} style={{ borderTop: "1px solid var(--rule)", padding: "8px 0" }}>
            <p style={{ margin: "0 0 6px", fontSize: 15 }}>{n + 1}. {it.before}<b>_____</b>{it.after}</p>
            <input
              aria-label={`Answer for sentence ${n + 1}`}
              value={answers[it.id] ?? ""}
              readOnly={checked}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              placeholder="Your answer"
              onChange={(e) => setAnswers((a) => ({ ...a, [it.id]: e.target.value }))}
              style={{ borderColor: checked ? (ok ? "var(--good)" : "var(--bad)") : undefined }}
            />
            {checked && (
              <p className={`verdict ${ok ? "good" : "bad"}`} role="status" style={{ margin: "6px 0 0", fontSize: 14 }}>
                {ok ? "Correct." : <>Answer: <b>{it.answer}</b></>}
              </p>
            )}
          </div>
        );
      })}
      {checked && items.length > 0 && <p style={{ margin: "10px 0 0", fontWeight: 600 }}>{right} of {items.length} correct ({pct}%)</p>}
      <div className="actions" style={{ margin: "10px 0 0" }}>
        {!checked ? (
          <button type="button" className="btn small primary" onClick={() => setChecked(true)} disabled={items.length === 0}>Check answers</button>
        ) : (
          <button type="button" className="btn small primary" onClick={build}>New quiz</button>
        )}
        {!checked && <button type="button" className="btn small" onClick={build}>Shuffle</button>}
      </div>
    </div>
  );
}

function useAttempts() {
  const [attempts, setAttempts] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(ATTEMPTS_KEY);
      if (raw) setAttempts(JSON.parse(raw) as Record<string, string>);
    } catch {
      /* ignore corrupted or blocked storage */
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(ATTEMPTS_KEY, JSON.stringify(attempts));
    } catch {
      /* storage full or blocked */
    }
  }, [attempts, loaded]);

  return [attempts, (id: string, text: string) => setAttempts((a) => ({ ...a, [id]: text }))] as const;
}

function RewriteTool() {
  const [attempts, setAttempt] = useAttempts();
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});

  return (
    <div>
      <Hint>Rewrite each plain sentence at a higher level, then compare with a model. Yours can differ.</Hint>
      {SENTENCE_UPGRADES.map((s, i) => (
        <div key={s.id} style={{ borderTop: "1px solid var(--rule)", padding: "8px 0" }}>
          <p style={{ margin: "0 0 6px", fontSize: 15 }}><b>{i + 1}.</b> {s.basic}</p>
          <textarea
            rows={2}
            placeholder="Your upgraded version…"
            value={attempts[s.id] ?? ""}
            onChange={(e) => setAttempt(s.id, e.target.value)}
            aria-label={`Your upgraded version of sentence ${i + 1}`}
            style={{ resize: "vertical" }}
          />
          <button
            type="button"
            className="btn small"
            style={{ marginTop: 6 }}
            onClick={() => setRevealed((r) => ({ ...r, [s.id]: !r[s.id] }))}
          >
            {revealed[s.id] ? "Hide model" : "Show model"}
          </button>
          {revealed[s.id] && <p className="muted" style={smallMuted}><b>Model:</b> {s.upgraded}</p>}
        </div>
      ))}
    </div>
  );
}

function Sidebar({ onInsert }: { onInsert: InsertFn }) {
  const [tab, setTab] = useState<SideTab>("connectors");
  return (
    <aside className="panel" aria-label="Writing tools" style={{ padding: 14, marginTop: 0 }}>
      <h2 style={{ fontSize: 20, marginBottom: 8 }}>Writing tools</h2>
      <div className="leveltabs" role="tablist" aria-label="Writing tools" style={{ flexWrap: "wrap", margin: "0 0 12px" }}>
        {SIDE_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            className="leveltab"
            style={{ padding: "4px 10px", fontSize: 13.5 }}
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "connectors" && <ConnectorsTool onInsert={onInsert} />}
      {tab === "upgrades" && <UpgradesTool onInsert={onInsert} />}
      {tab === "collocations" && <CollocationsTool onInsert={onInsert} />}
      {tab === "quiz" && <QuizTool />}
      {tab === "rewrite" && <RewriteTool />}
    </aside>
  );
}

/* ================= page ================= */

const LAYOUT_CSS = `
.mw-layout { display: grid; grid-template-columns: minmax(0, 1fr) 320px; grid-template-areas: "editor side" "saved side"; gap: 0 24px; align-items: start; }
.mw-editor { grid-area: editor; min-width: 0; }
.mw-saved { grid-area: saved; min-width: 0; }
.mw-side { grid-area: side; min-width: 0; position: sticky; top: 12px; max-height: calc(100vh - 24px); overflow-y: auto; }
@media (max-width: 900px) {
  .mw-layout { grid-template-columns: minmax(0, 1fr); grid-template-areas: "editor" "side" "saved"; }
  .mw-side { position: static; max-height: none; overflow: visible; }
}
`;

export default function MyWritingPage() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [autoCheck, setAutoCheck] = useState(true);
  const [lang, setLang] = useState("en-US");
  const [check, setCheck] = useState<CheckState>(EMPTY_CHECK);
  const [ignored, setIgnored] = useState<string[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const caretRef = useRef<{ start: number; end: number } | null>(null);

  // Load once on the client: saved writing, the unsaved draft, and checker settings
  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Entry[];
        if (Array.isArray(parsed)) setEntries(parsed);
      }
    } catch {
      /* corrupted or blocked storage: start empty */
    }
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) {
        const d = JSON.parse(raw) as { title?: string; text?: string };
        if (typeof d.title === "string") setTitle(d.title);
        if (typeof d.text === "string") setText(d.text);
      }
    } catch {
      /* ignore */
    }
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (raw) {
        const p = JSON.parse(raw) as { auto?: boolean; lang?: string };
        if (typeof p.auto === "boolean") setAutoCheck(p.auto);
        if (typeof p.lang === "string" && LANGS.some((l) => l.code === p.lang)) setLang(p.lang);
      }
    } catch {
      /* ignore */
    }
    setLoaded(true);
  }, []);

  // Save writing, draft and settings on every change
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(entries));
    } catch {
      /* storage full or blocked */
    }
  }, [entries, loaded]);

  useEffect(() => {
    if (!loaded || editingId) return; // a draft is only for new writing
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ title, text }));
    } catch {
      /* ignore */
    }
  }, [title, text, editingId, loaded]);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ auto: autoCheck, lang }));
    } catch {
      /* ignore */
    }
  }, [autoCheck, lang, loaded]);

  async function runCheck(source: string, language: string) {
    if (!source.trim()) {
      setCheck(EMPTY_CHECK);
      return;
    }
    if (source.length > MAX_CHARS) {
      setCheck({ status: "error", text: source, matches: [], message: `Too long to check at once (limit ${MAX_CHARS.toLocaleString()} characters).` });
      return;
    }
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setCheck((c) => ({ ...c, status: "checking", message: "" }));
    try {
      const res = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: new URLSearchParams({ text: source, language }),
        signal: ctrl.signal,
      });
      if (res.status === 429) {
        setCheck({ status: "error", text: source, matches: [], message: "The free checker is busy (too many checks). Wait a minute, then press Check now." });
        return;
      }
      if (!res.ok) {
        setCheck({ status: "error", text: source, matches: [], message: `The checker returned an error (${res.status}).` });
        return;
      }
      const data = (await res.json()) as { matches?: LTMatch[] };
      setCheck({ status: "done", text: source, matches: data.matches ?? [], message: "" });
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setCheck({
        status: "error",
        text: source,
        matches: [],
        message: "Couldn't reach the checker. Check your connection. Your browser's own spell check (red underlines) still works.",
      });
    }
  }

  // Auto-check a moment after you stop typing
  useEffect(() => {
    if (!loaded || !autoCheck) return;
    if (!text.trim()) {
      setCheck(EMPTY_CHECK);
      return;
    }
    const t = setTimeout(() => {
      void runCheck(text, lang);
    }, DEBOUNCE_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, autoCheck, lang, loaded]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const ignoreKey = (m: LTMatch) => `${m.rule.id}|${check.text.slice(m.offset, m.offset + m.length).toLowerCase()}`;
  const visible = check.matches.filter((m) => !ignored.includes(ignoreKey(m)));
  const stale = check.status !== "idle" && check.text !== text;
  const counts: Record<Kind, number> = { spelling: 0, grammar: 0, style: 0 };
  visible.forEach((m) => {
    counts[kindOf(m)] += 1;
  });

  function applyFix(m: LTMatch, value: string) {
    if (check.text !== text) return; // the text changed since this was checked
    setText(text.slice(0, m.offset) + value + text.slice(m.offset + m.length));
  }

  /** Put a word or phrase from the sidebar into the writing, at the cursor (or at the end). */
  function insertText(snippet: string) {
    const c = caretRef.current ?? { start: text.length, end: text.length };
    const start = Math.min(c.start, text.length);
    const end = Math.min(c.end, text.length);
    const before = text.slice(0, start);
    const after = text.slice(end).replace(/^ /, "");
    const piece = (before.length > 0 && !/\s$/.test(before) ? " " : "") + snippet + " ";
    setText(before + piece + after);
    const pos = start + piece.length;
    caretRef.current = { start: pos, end: pos };
    requestAnimationFrame(() => {
      const el = textRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  }

  function reset() {
    setTitle("");
    setText("");
    setEditingId(null);
    setError("");
    caretRef.current = null;
  }

  function save() {
    const t = title.trim();
    if (!t) {
      setError("A title is required.");
      return;
    }
    const now = Date.now();
    if (editingId) {
      setEntries((list) => list.map((e) => (e.id === editingId ? { ...e, title: t, text, updatedAt: now } : e)));
      setNotice(`Saved changes to “${t}”.`);
    } else {
      setEntries((list) => [{ id: uid(), title: t, text, createdAt: now, updatedAt: now }, ...list]);
      setNotice(`Saved “${t}”.`);
    }
    reset();
  }

  function edit(e: Entry) {
    setEditingId(e.id);
    setTitle(e.title);
    setText(e.text);
    setError("");
    setNotice("");
    caretRef.current = null;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function remove(e: Entry) {
    if (!confirm(`Delete “${e.title}”?`)) return;
    setEntries((list) => list.filter((x) => x.id !== e.id));
    if (editingId === e.id) reset();
    setNotice(`Deleted “${e.title}”.`);
  }

  if (!loaded) return <p className="muted">Opening your notebook…</p>;

  let status: string;
  if (check.status === "checking") status = "Checking…";
  else if (check.status === "error") status = check.message;
  else if (stale) status = autoCheck ? "Text changed — checking in a moment…" : "Text changed — press Check now.";
  else if (check.status === "done") status = visible.length === 0 ? "No issues found." : `${visible.length} ${visible.length === 1 ? "issue" : "issues"} found.`;
  else status = autoCheck ? "Start typing and it checks automatically." : "Auto-check is off. Press Check now.";

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: LAYOUT_CSS }} />
      <h1>My Writing</h1>
      <p className="lede">Type your practice here, check it, and save it. The tools on the side help you while you write.</p>

      <div className="mw-layout">
        <div className="mw-editor">
          <section className="panel" aria-labelledby="mw-form-h">
            <h2 id="mw-form-h">{editingId ? "Edit writing" : "New writing"}</h2>
            <div className="field" style={{ marginBottom: 14 }}>
              <label htmlFor="mw-title">Title (required)</label>
              <input
                id="mw-title"
                value={title}
                maxLength={120}
                aria-required="true"
                aria-invalid={error ? true : undefined}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (error) setError("");
                }}
                placeholder="e.g. Technology and education"
              />
            </div>
            <div className="field">
              <label htmlFor="mw-text">Your writing</label>
              <textarea
                id="mw-text"
                ref={textRef}
                rows={12}
                lang={lang}
                spellCheck={true}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onSelect={(e) => {
                  const t = e.currentTarget;
                  caretRef.current = { start: t.selectionStart, end: t.selectionEnd };
                }}
                placeholder="Start typing…"
                style={{ resize: "vertical" }}
              />
            </div>
            <p className="muted" style={{ margin: "6px 0 0" }}>
              {wordCount(text)} {wordCount(text) === 1 ? "word" : "words"}
              {!editingId && " · your draft is kept automatically"}
            </p>
            {error && <p className="form-error" role="alert" style={{ marginTop: 8 }}>{error}</p>}
            <div className="actions">
              <button type="button" className="btn primary" onClick={save}>{editingId ? "Save changes" : "Save"}</button>
              {editingId && <button type="button" className="btn" onClick={reset}>Cancel</button>}
            </div>
          </section>

          <section className="panel" aria-labelledby="mw-check-h" style={{ marginTop: 16 }}>
            <h2 id="mw-check-h">Spelling &amp; grammar</h2>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "flex-end", marginBottom: 10 }}>
              <div className="field" style={{ maxWidth: 200 }}>
                <label htmlFor="mw-lang">Language</label>
                <select id="mw-lang" value={lang} onChange={(e) => setLang(e.target.value)}>
                  {LANGS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
                </select>
              </div>
              <label className="inline" style={{ paddingBottom: 10 }}>
                <input
                  type="checkbox"
                  checked={autoCheck}
                  onChange={(e) => setAutoCheck(e.target.checked)}
                  style={{ width: "auto", marginRight: 8 }}
                />
                Auto-check
              </label>
              <button
                type="button"
                className="btn"
                onClick={() => void runCheck(text, lang)}
                disabled={!text.trim() || check.status === "checking"}
              >
                Check now
              </button>
            </div>
            <p role="status" aria-live="polite" style={{ margin: "0 0 4px", fontWeight: 600 }}>{status}</p>
            <p className="muted" style={{ fontSize: 14, margin: 0 }}>
              Checking sends your text to LanguageTool (languagetool.org). Turn off Auto-check and don't press Check now to keep it on your device.
            </p>

            {check.status === "done" && visible.length > 0 && (
              <>
                <p className="chips">
                  {(Object.keys(counts) as Kind[])
                    .filter((k) => counts[k] > 0)
                    .map((k) => (
                      <span key={k} className="chip" style={{ borderColor: KIND_COLOR[k], color: KIND_COLOR[k] }}>
                        {counts[k]} {k}
                      </span>
                    ))}
                </p>
                <Highlighted text={check.text} matches={visible} />
                <ul className="qa-list">
                  {visible.map((m) => {
                    const kind = kindOf(m);
                    return (
                      <li className="qa-item" key={`${m.offset}-${m.rule.id}`}>
                        <p style={{ margin: "0 0 8px" }}>
                          <span className="chip" style={{ borderColor: KIND_COLOR[kind], color: KIND_COLOR[kind], marginRight: 8 }}>{kind}</span>
                          <b>{check.text.slice(m.offset, m.offset + m.length) || "·"}</b>{" "}
                          <span className="muted">— {m.message}</span>
                        </p>
                        <div className="actions" style={{ margin: 0 }}>
                          {m.replacements.slice(0, 5).map((r) => (
                            <button
                              key={r.value}
                              type="button"
                              className="btn small"
                              disabled={stale || check.status !== "done"}
                              onClick={() => applyFix(m, r.value)}
                            >
                              {r.value === "" ? "(remove)" : r.value}
                            </button>
                          ))}
                          <button type="button" className="btn small ghost" onClick={() => setIgnored((list) => [...list, ignoreKey(m)])}>
                            Ignore
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </section>

          <p className="notice" role="status" aria-live="polite">{notice}</p>
        </div>

        <div className="mw-side">
          <Sidebar onInsert={insertText} />
        </div>

        <div className="mw-saved">
          <section className="block" aria-labelledby="mw-list-h" style={{ marginTop: 16 }}>
            <h2 id="mw-list-h">Saved ({entries.length})</h2>
            {entries.length === 0 ? (
              <p className="empty">Nothing saved yet.</p>
            ) : (
              <div className="passage-list">
                {entries.map((e) => (
                  <article className="passage" key={e.id}>
                    <h3>{e.title}</h3>
                    <p className="muted">
                      {new Date(e.createdAt).toLocaleString()} · {wordCount(e.text)} {wordCount(e.text) === 1 ? "word" : "words"}
                      {e.updatedAt !== e.createdAt && " · edited"}
                    </p>
                    {e.text && <p className="passage-text" style={{ whiteSpace: "pre-wrap" }}>{e.text}</p>}
                    <div className="actions">
                      <button type="button" className="btn small" onClick={() => edit(e)}>Edit</button>
                      <button type="button" className="btn small danger" onClick={() => remove(e)}>Delete</button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
