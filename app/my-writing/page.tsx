"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { uid } from "@/lib/utils";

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

  function reset() {
    setTitle("");
    setText("");
    setEditingId(null);
    setError("");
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
      <h1>My Writing</h1>
      <p className="lede">Type your practice here, check it, and save it.</p>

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
            rows={12}
            lang={lang}
            spellCheck={true}
            value={text}
            onChange={(e) => setText(e.target.value)}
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
    </>
  );
}
