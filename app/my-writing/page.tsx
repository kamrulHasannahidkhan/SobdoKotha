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
  return (
    <div className="mw-preview-box">
      <p className="passage-text" style={{ whiteSpace: "pre-wrap", margin: 0 }}>{parts}</p>
    </div>
  );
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

const smallMuted = { fontSize: 13, margin: "6px 0 0", lineHeight: 1.45 } as const;

function Hint({ children }: { children: ReactNode }) {
  return <p className="muted" style={{ fontSize: 13, margin: "0 0 12px", lineHeight: 1.45 }}>{children}</p>;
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
      <div className="mw-tool-filters">
        <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="sb-conn-q" className="mw-sr-label">Search</label>
          <input id="sb-conn-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search connectors…" />
        </div>
        <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="sb-conn-cat" className="mw-sr-label">Type</label>
          <select id="sb-conn-cat" value={cat} onChange={(e) => setCat(e.target.value as ConnectorCategory | "all")}>
            <option value="all">All categories</option>
            {categories.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
          </select>
        </div>
      </div>
      {shown.length === 0 && <p className="empty">No connectors match.</p>}
      {categories.map((c) => {
        const group = shown.filter((x) => x.category === c);
        if (group.length === 0) return null;
        return (
          <div key={c} style={{ marginTop: 14 }}>
            <p className="mw-cat-heading">{CATEGORY_LABEL[c]}</p>
            {group.map((x) => (
              <div key={x.id} className="mw-tool-item">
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
      <div className="field" style={{ marginBottom: 10 }}>
        <label htmlFor="sb-alt-q" className="mw-sr-label">Search</label>
        <input id="sb-alt-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search plain words (e.g. big)…" />
      </div>
      {shown.length === 0 && <p className="empty">No words match.</p>}
      {shown.map((w) => (
        <div key={w.id} className="mw-tool-item">
          <p style={{ margin: "0 0 8px", fontWeight: 600, fontSize: 14.5 }}>{w.common}</p>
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
      <div className="field" style={{ marginBottom: 10 }}>
        <label htmlFor="sb-col-q" className="mw-sr-label">Search</label>
        <input id="sb-col-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search phrases (e.g. impact)…" />
      </div>
      {shown.length === 0 && <p className="empty">No phrases match.</p>}
      {shown.map((c) => (
        <div key={c.id} className="mw-tool-item">
          <button type="button" className="btn small" onClick={() => onInsert(c.phrase)}>{c.phrase}</button>
          <p style={{ fontSize: 13.5, margin: "6px 0 0", fontWeight: 500 }}>{c.meaning}</p>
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
      <div className="leveltabs" style={{ flexWrap: "wrap", margin: "0 0 12px" }}>
        <button type="button" className="leveltab" style={{ padding: "5px 12px", fontSize: 13 }} aria-selected={kind === "collocations"} onClick={() => setKind("collocations")}>Collocations</button>
        <button type="button" className="leveltab" style={{ padding: "5px 12px", fontSize: 13 }} aria-selected={kind === "connectors"} onClick={() => setKind("connectors")}>Connectors</button>
      </div>
      <div className="mw-word-bank">
        {bank.map((b) => <span className="chip" key={b}>{b}</span>)}
      </div>
      {items.map((it, n) => {
        const ok = isRight(it);
        return (
          <div key={it.id} className="mw-tool-item">
            <p style={{ margin: "0 0 8px", fontSize: 14.5, lineHeight: 1.5 }}>{n + 1}. {it.before}<b>_____</b>{it.after}</p>
            <input
              aria-label={`Answer for sentence ${n + 1}`}
              value={answers[it.id] ?? ""}
              readOnly={checked}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              placeholder="Type your answer…"
              onChange={(e) => setAnswers((a) => ({ ...a, [it.id]: e.target.value }))}
              style={{ borderColor: checked ? (ok ? "var(--good)" : "var(--bad)") : undefined }}
            />
            {checked && (
              <p className={`verdict ${ok ? "good" : "bad"}`} role="status" style={{ margin: "6px 0 0", fontSize: 13.5 }}>
                {ok ? "Correct." : <>Answer: <b>{it.answer}</b></>}
              </p>
            )}
          </div>
        );
      })}
      {checked && items.length > 0 && (
        <div className="mw-quiz-score">
          Score: <b>{right} / {items.length}</b> ({pct}%)
        </div>
      )}
      <div className="actions" style={{ margin: "12px 0 0" }}>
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
        <div key={s.id} className="mw-tool-item">
          <p style={{ margin: "0 0 8px", fontSize: 14.5, lineHeight: 1.5 }}><b>{i + 1}.</b> {s.basic}</p>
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
            className="btn small ghost"
            style={{ marginTop: 6 }}
            onClick={() => setRevealed((r) => ({ ...r, [s.id]: !r[s.id] }))}
          >
            {revealed[s.id] ? "Hide model" : "Show model"}
          </button>
          {revealed[s.id] && (
            <div className="mw-model-box">
              <b>Model:</b> {s.upgraded}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function Sidebar({ onInsert }: { onInsert: InsertFn }) {
  const [tab, setTab] = useState<SideTab>("connectors");
  return (
    <aside className="panel mw-sidebar-panel" aria-label="Writing tools">
      <div className="mw-sidebar-header">
        <h2 style={{ fontSize: 18, margin: 0 }}>Writing tools</h2>
      </div>
      <div className="leveltabs mw-side-tabs" role="tablist" aria-label="Writing tools">
        {SIDE_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            className="leveltab"
            style={{ padding: "5px 10px", fontSize: 13 }}
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="mw-sidebar-body">
        {tab === "connectors" && <ConnectorsTool onInsert={onInsert} />}
        {tab === "upgrades" && <UpgradesTool onInsert={onInsert} />}
        {tab === "collocations" && <CollocationsTool onInsert={onInsert} />}
        {tab === "quiz" && <QuizTool />}
        {tab === "rewrite" && <RewriteTool />}
      </div>
    </aside>
  );
}

/* ================= page ================= */

const LAYOUT_CSS = `
.mw-header { margin-bottom: 20px; }
.mw-header h1 { margin-bottom: 6px; }
.mw-header .lede { margin: 0; max-width: 65ch; }

.mw-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 360px;
  grid-template-areas: "editor side" "saved side";
  gap: 24px 28px;
  align-items: start;
}
.mw-editor { grid-area: editor; min-width: 0; }
.mw-saved { grid-area: saved; min-width: 0; }
.mw-side {
  grid-area: side;
  min-width: 0;
  position: sticky;
  top: 16px;
  max-height: calc(100vh - 32px);
  display: flex;
  flex-direction: column;
}

/* Document-style editor card */
.mw-editor-card { padding: 20px 22px; }
.mw-editor-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}
.mw-badge {
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  opacity: 0.7;
}
.mw-title-input {
  width: 100%;
  font-size: 1.25rem !important;
  font-weight: 600 !important;
  padding: 6px 0 10px !important;
  border: none !important;
  border-bottom: 1px solid var(--rule) !important;
  border-radius: 0 !important;
  background: transparent !important;
  box-shadow: none !important;
}
.mw-title-input:focus {
  outline: none;
  border-bottom-color: currentColor !important;
}
.mw-textarea {
  line-height: 1.65 !important;
  font-size: 15.5px !important;
  padding: 12px 14px !important;
  border-radius: 8px;
}
.mw-editor-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--rule);
}
.mw-word-meta { font-size: 13.5px; margin: 0; }

/* Checker panel */
.mw-checker-card { padding: 18px 22px; margin-top: 20px; }
.mw-checker-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 12px;
  margin-bottom: 12px;
  border-bottom: 1px solid var(--rule);
}
.mw-checker-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.mw-checker-controls select { width: auto; padding: 6px 10px; font-size: 13.5px; }
.mw-status-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}
.mw-preview-box {
  margin: 14px 0;
  padding: 14px 16px;
  border-radius: 8px;
  border: 1px solid var(--rule);
  background: rgba(127, 127, 127, 0.04);
  line-height: 1.65;
}
.mw-issue-item {
  border-left: 3px solid var(--rule);
  padding-left: 12px !important;
}

/* Sidebar */
.mw-sidebar-panel {
  padding: 0 !important;
  margin-top: 0 !important;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  max-height: calc(100vh - 32px);
}
.mw-sidebar-header {
  padding: 14px 16px 10px;
}
.mw-side-tabs {
  padding: 0 16px 10px;
  margin: 0 !important;
  border-bottom: 1px solid var(--rule);
  flex-wrap: wrap;
  gap: 4px;
}
.mw-sidebar-body {
  padding: 14px 16px;
  overflow-y: auto;
  flex: 1;
}
.mw-tool-filters {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-bottom: 10px;
}
.mw-sr-label {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
}
.mw-cat-heading {
  font-size: 12px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  opacity: 0.65;
  margin: 0 0 6px;
}
.mw-tool-item {
  border-top: 1px solid var(--rule);
  padding: 10px 0;
}
.mw-word-bank {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 10px;
  margin-bottom: 10px;
  border-radius: 8px;
  border: 1px dashed var(--rule);
  background: rgba(127, 127, 127, 0.03);
}
.mw-quiz-score {
  margin-top: 12px;
  padding: 8px 12px;
  border-radius: 6px;
  background: rgba(127, 127, 127, 0.06);
  font-size: 14px;
}
.mw-model-box {
  margin-top: 8px;
  padding: 8px 10px;
  border-radius: 6px;
  background: rgba(127, 127, 127, 0.05);
  font-size: 13.5px;
  line-height: 1.45;
}

/* Saved entries */
.mw-saved-card { padding: 16px 18px !important; }
.mw-saved-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}
.mw-saved-head h3 { margin: 0; font-size: 17px; }
.mw-saved-excerpt {
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
  margin: 8px 0 12px !important;
  opacity: 0.9;
}

@media (max-width: 960px) {
  .mw-layout {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: "editor" "side" "saved";
  }
  .mw-side, .mw-sidebar-panel {
    position: static;
    max-height: none;
    overflow: visible;
  }
  .mw-sidebar-body { overflow-y: visible; }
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
      <header className="mw-header">
        <h1>My Writing</h1>
        <p className="lede">Type your practice here, check it, and save it. The tools on the side help you while you write.</p>
      </header>

      <div className="mw-layout">
        <div className="mw-editor">
          <section className="panel mw-editor-card" aria-labelledby="mw-form-h">
            <div className="mw-editor-top">
              <h2 id="mw-form-h" className="mw-badge" style={{ margin: 0 }}>
                {editingId ? "Editing entry" : "New entry"}
              </h2>
              {notice && (
                <span className="notice" role="status" aria-live="polite" style={{ margin: 0, fontSize: 13.5 }}>
                  {notice}
                </span>
              )}
            </div>

            <div className="field" style={{ marginBottom: 14 }}>
              <label htmlFor="mw-title" className="mw-sr-label">Title (required)</label>
              <input
                id="mw-title"
                className="mw-title-input"
                value={title}
                maxLength={120}
                aria-required="true"
                aria-invalid={error ? true : undefined}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (error) setError("");
                }}
                placeholder="Untitled piece (e.g. Technology and education)…"
              />
            </div>

            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="mw-text" className="mw-sr-label">Your writing</label>
              <textarea
                id="mw-text"
                className="mw-textarea"
                ref={textRef}
                rows={13}
                lang={lang}
                spellCheck={true}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onSelect={(e) => {
                  const t = e.currentTarget;
                  caretRef.current = { start: t.selectionStart, end: t.selectionEnd };
                }}
                placeholder="Start writing here…"
                style={{ resize: "vertical" }}
              />
            </div>

            {error && <p className="form-error" role="alert" style={{ marginTop: 10 }}>{error}</p>}

            <div className="mw-editor-footer">
              <p className="muted mw-word-meta">
                <b>{wordCount(text)}</b> {wordCount(text) === 1 ? "word" : "words"}
                {!editingId && " · Draft saved automatically"}
              </p>
              <div className="actions" style={{ margin: 0 }}>
                {editingId && <button type="button" className="btn" onClick={reset}>Cancel</button>}
                <button type="button" className="btn primary" onClick={save}>{editingId ? "Save changes" : "Save piece"}</button>
              </div>
            </div>
          </section>

          <section className="panel mw-checker-card" aria-labelledby="mw-check-h">
            <div className="mw-checker-bar">
              <h2 id="mw-check-h" style={{ margin: 0, fontSize: 18 }}>Spelling &amp; grammar</h2>
              <div className="mw-checker-controls">
                <label htmlFor="mw-lang" className="mw-sr-label">Language</label>
                <select id="mw-lang" value={lang} onChange={(e) => setLang(e.target.value)}>
                  {LANGS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
                </select>
                <label className="inline" style={{ fontSize: 13.5, margin: 0 }}>
                  <input
                    type="checkbox"
                    checked={autoCheck}
                    onChange={(e) => setAutoCheck(e.target.checked)}
                    style={{ width: "auto", marginRight: 6 }}
                  />
                  Auto-check
                </label>
                <button
                  type="button"
                  className="btn small"
                  onClick={() => void runCheck(text, lang)}
                  disabled={!text.trim() || check.status === "checking"}
                >
                  Check now
                </button>
              </div>
            </div>

            <div className="mw-status-row">
              <p role="status" aria-live="polite" style={{ margin: 0, fontWeight: 600, fontSize: 14.5 }}>{status}</p>
              {check.status === "done" && visible.length > 0 && (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {(Object.keys(counts) as Kind[])
                    .filter((k) => counts[k] > 0)
                    .map((k) => (
                      <span key={k} className="chip" style={{ borderColor: KIND_COLOR[k], color: KIND_COLOR[k], margin: 0 }}>
                        {counts[k]} {k}
                      </span>
                    ))}
                </div>
              )}
            </div>

            <p className="muted" style={{ fontSize: 13, margin: 0 }}>
              Checks via LanguageTool (languagetool.org). Turn off Auto-check to keep text on your device.
            </p>

            {check.status === "done" && visible.length > 0 && (
              <>
                <Highlighted text={check.text} matches={visible} />
                <ul className="qa-list" style={{ marginTop: 12 }}>
                  {visible.map((m) => {
                    const kind = kindOf(m);
                    return (
                      <li
                        className="qa-item mw-issue-item"
                        key={`${m.offset}-${m.rule.id}`}
                        style={{ borderLeftColor: KIND_COLOR[kind] }}
                      >
                        <p style={{ margin: "0 0 8px", fontSize: 14.5 }}>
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
        </div>

        <div className="mw-side">
          <Sidebar onInsert={insertText} />
        </div>

        <div className="mw-saved">
          <section className="block" aria-labelledby="mw-list-h" style={{ marginTop: 4 }}>
            <h2 id="mw-list-h" style={{ fontSize: 19, marginBottom: 12 }}>Saved pieces ({entries.length})</h2>
            {entries.length === 0 ? (
              <p className="empty">Nothing saved yet. Your completed pieces will appear here.</p>
            ) : (
              <div className="passage-list">
                {entries.map((e) => (
                  <article className="passage mw-saved-card" key={e.id}>
                    <div className="mw-saved-head">
                      <h3>{e.title}</h3>
                      <span className="muted" style={{ fontSize: 13 }}>
                        {new Date(e.createdAt).toLocaleDateString()} · {wordCount(e.text)} {wordCount(e.text) === 1 ? "word" : "words"}
                        {e.updatedAt !== e.createdAt && " · edited"}
                      </span>
                    </div>
                    {e.text && (
                      <p className="passage-text mw-saved-excerpt" style={{ whiteSpace: "pre-wrap" }}>
                        {e.text}
                      </p>
                    )}
                    <div className="actions" style={{ margin: 0 }}>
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