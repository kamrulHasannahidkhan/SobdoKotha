"use client";

import { useEffect, useState } from "react";
import { uid } from "@/lib/utils";

type Entry = { id: string; title: string; text: string; createdAt: number; updatedAt: number };

const KEY = "shobdo-khata:my-writing";

const wordCount = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);

export default function MyWritingPage() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Load once on the client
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
    setLoaded(true);
  }, []);

  // Save on every change
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(entries));
    } catch {
      /* storage full or blocked */
    }
  }, [entries, loaded]);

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

  return (
    <>
      <h1>My Writing</h1>
      <p className="lede">Type your practice here and save it.</p>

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
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Start typing…"
            style={{ resize: "vertical" }}
          />
        </div>
        <p className="muted" style={{ margin: "6px 0 0" }}>{wordCount(text)} {wordCount(text) === 1 ? "word" : "words"}</p>
        {error && <p className="form-error" role="alert" style={{ marginTop: 8 }}>{error}</p>}
        <div className="actions">
          <button type="button" className="btn primary" onClick={save}>{editingId ? "Save changes" : "Save"}</button>
          {editingId && <button type="button" className="btn" onClick={reset}>Cancel</button>}
        </div>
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
