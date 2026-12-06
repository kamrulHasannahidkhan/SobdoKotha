"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "@/lib/store";
import { WordForm } from "@/components/WordForm";
import { SpeakButton } from "@/components/SpeakButton";
import { isDue, isMastered, isNew, isWeak, MAX_BOX } from "@/lib/srs";
import { BUILTIN_DECKS, DECKS, deckOf, type DeckId } from "@/lib/decks";
import { download, parseCSV, parseTags, toCSV, wordKey, normalize } from "@/lib/utils";
import type { ImportItem, Word, WordInput } from "@/lib/types";

type Filter = "all" | "starred" | "due" | "weak" | "new" | "mastered";
type Sort = "newest" | "az" | "weakest";
const PAGE = 50;

const WORDS_CSS = `
.wd-hero {
  position: relative;
  overflow: hidden;
  border-radius: 16px;
  padding: 22px 26px;
  margin-bottom: 18px;
  color: #fff;
  background: linear-gradient(125deg, #4f46e5 0%, #7c3aed 55%, #db2777 100%);
  box-shadow: 0 12px 28px -10px rgba(79, 70, 229, 0.45);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
.wd-hero h1 {
  margin: 0;
  font-size: 1.75rem;
  letter-spacing: -0.02em;
  color: #fff;
}
.wd-hero-sub {
  margin: 4px 0 0;
  font-size: 14px;
  color: rgba(255, 255, 255, 0.88);
}
.wd-hero-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.wd-stat-pill {
  padding: 6px 12px;
  border-radius: 999px;
  font-size: 12.5px;
  font-weight: 600;
  background: rgba(255, 255, 255, 0.16);
  border: 1px solid rgba(255, 255, 255, 0.25);
  backdrop-filter: blur(6px);
  color: #fff;
}

.wd-decktabs {
  gap: 8px;
  margin-bottom: 22px;
}
.wd-decktabs .decktab {
  border-radius: 10px;
  transition: transform 0.14s ease, box-shadow 0.14s ease, border-color 0.14s ease;
}
.wd-decktabs .decktab:hover {
  transform: translateY(-1px);
}
.wd-decktabs .decktab[aria-selected="true"] {
  border-color: #6366f1;
  box-shadow: 0 4px 14px -4px rgba(99, 102, 241, 0.4);
}
.wd-decktabs .decktab .count {
  margin-left: 7px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 700;
  background: rgba(99, 102, 241, 0.14);
  color: #4f46e5;
}
.wd-decktabs .decktab[aria-selected="true"] .count {
  background: #4f46e5;
  color: #fff;
}

.wd-add-panel {
  padding: 22px 24px;
  margin-bottom: 18px;
  border-radius: 14px;
  border: 1px solid rgba(99, 102, 241, 0.22);
  background: linear-gradient(180deg, rgba(99, 102, 241, 0.04) 0%, transparent 100%);
}
.wd-add-panel h2 {
  margin: 0 0 14px;
  font-size: 18px;
  display: flex;
  align-items: center;
  gap: 8px;
}
.wd-add-panel h2::before {
  content: "";
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: linear-gradient(135deg, #6366f1, #ec4899);
}
.wd-add-panel details.bulk {
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px dashed var(--rule);
}
.wd-add-panel details.bulk summary {
  cursor: pointer;
  font-weight: 600;
  font-size: 14px;
  color: #6366f1;
}

.wd-notice-banner {
  padding: 10px 16px;
  border-radius: 10px;
  margin: 0 0 16px;
  font-size: 14px;
  font-weight: 500;
  border-left: 4px solid #6366f1;
  background: rgba(99, 102, 241, 0.09);
}

.wd-list-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin: 20px 0 12px;
}
.wd-list-head h2 { margin: 0; font-size: 19px; }

.wd-toolbar {
  display: grid;
  grid-template-columns: minmax(190px, 1.6fr) repeat(3, minmax(130px, 1fr));
  gap: 12px;
  margin-bottom: 18px;
  padding: 14px 16px;
  border-radius: 12px;
  border: 1px solid var(--rule);
  background: rgba(127, 127, 127, 0.03);
  align-items: end;
}
.wd-toolbar .field { margin: 0; }
.wd-toolbar input,
.wd-toolbar select {
  border-radius: 8px;
}

.wd-wordlist {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 0;
  list-style: none;
}
.wd-wordlist > li {
  padding: 16px 20px;
  border-radius: 14px;
  border: 1px solid var(--rule);
  background: var(--panel, transparent);
  transition: transform 0.15s ease, box-shadow 0.15s ease, border-color 0.15s ease;
}
.wd-wordlist > li:hover {
  transform: translateY(-2px);
  border-color: rgba(99, 102, 241, 0.45);
  box-shadow: 0 10px 24px -14px rgba(15, 23, 42, 0.25);
}
.wd-wordlist > li.is-starred {
  border-left: 4px solid #f59e0b;
}

.wd-word-top {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px 14px;
}
.wd-word-main {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.wd-word-main .w-en {
  font-size: 1.15rem;
  font-weight: 700;
  letter-spacing: -0.01em;
}
.wd-word-main .pos {
  font-size: 12px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(124, 58, 237, 0.1);
  color: #7c3aed;
}
.wd-word-bn {
  font-size: 1.12rem;
  font-weight: 600;
  margin-top: 5px;
  color: #4f46e5;
}
.wd-word-meta {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--rule);
  font-size: 13.5px;
}
.wd-word-meta .ex {
  margin: 0 0 8px;
  line-height: 1.5;
  font-style: italic;
}
.wd-word-meta .chips {
  margin: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.wd-word-meta .chip {
  border-radius: 999px;
  font-size: 12px;
  font-weight: 500;
}
.wd-word-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.wd-star-btn[aria-pressed="true"] {
  color: #d97706;
  background: rgba(245, 158, 11, 0.12);
}

.wd-data-panel {
  margin-top: 30px;
  padding: 22px 24px;
  border-radius: 14px;
}
.wd-data-panel h2 { margin: 0 0 6px; font-size: 18px; }
.wd-data-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 14px;
}
.wd-danger-zone {
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px dashed rgba(239, 68, 68, 0.35);
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.wd-dialog {
  border: 1px solid var(--rule);
  border-radius: 16px;
  padding: 24px 26px;
  max-width: 540px;
  width: calc(100% - 32px);
  box-shadow: 0 24px 48px -12px rgba(0, 0, 0, 0.35);
}
.wd-dialog::backdrop {
  background: rgba(15, 23, 42, 0.55);
  backdrop-filter: blur(3px);
}
.wd-dialog h2 { margin: 0 0 14px; font-size: 19px; }

@media (max-width: 820px) {
  .wd-toolbar { grid-template-columns: 1fr 1fr; }
}
@media (max-width: 520px) {
  .wd-toolbar { grid-template-columns: 1fr; }
  .wd-hero { padding: 18px 20px; }
}
`;

function EditDialog({ word, onClose, onSave }: { word: Word | null; onClose: () => void; onSave: (v: WordInput) => string | null }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (word && !d.open) d.showModal();
    if (!word && d.open) d.close();
  }, [word]);
  return (
    <dialog
      ref={ref}
      className="wd-dialog"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      aria-labelledby="edit-h"
    >
      {word && (
        <>
          <h2 id="edit-h">Edit word</h2>
          <WordForm
            key={word.id}
            initial={word}
            submitLabel="Save changes"
            onSubmit={(v) => {
              const err = onSave(v);
              if (!err) onClose();
              return err;
            }}
            onCancel={onClose}
          />
        </>
      )}
    </dialog>
  );
}

function parseBulk(text: string): ImportItem[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap((line) => {
      const m = line.match(/^(.*?)(?:\t|\s+[-–—=:]\s+|\s*=\s*)(.+)$/) ?? line.match(/^([^,]+),(.+)$/);
      if (!m) return [];
      return [{ english: m[1].trim(), bangla: m[2].trim(), pos: "", example: "", tags: [] }];
    });
}

function fromRows(rows: string[][]): ImportItem[] {
  if (!rows.length) return [];
  const head = rows[0].map((c) => c.trim().toLowerCase());
  const hasHeader = head[0] === "english";
  const col = (name: string, fallback: number) => (hasHeader && head.indexOf(name) >= 0 ? head.indexOf(name) : fallback);
  const iEn = col("english", 0), iBn = col("bangla", 1), iPos = col("pos", 2), iEx = col("example", 3), iTags = col("tags", 4);
  return rows.slice(hasHeader ? 1 : 0).map((r) => ({
    english: r[iEn] ?? "",
    bangla: r[iBn] ?? "",
    pos: (r[iPos] ?? "").trim().toLowerCase(),
    example: r[iEx] ?? "",
    tags: parseTags(r[iTags] ?? ""),
  }));
}

function fromJSON(data: unknown): ImportItem[] {
  const list = Array.isArray(data) ? data : Array.isArray((data as { words?: unknown })?.words) ? (data as { words: unknown[] }).words : [];
  return list.flatMap((x) => {
    if (!x || typeof x !== "object") return [];
    const o = x as Record<string, unknown>;
    if (typeof o.english !== "string" || typeof o.bangla !== "string") return [];
    const num = (v: unknown) => (typeof v === "number" ? v : undefined);
    return [{
      english: o.english,
      bangla: o.bangla,
      pos: typeof o.pos === "string" ? o.pos : "",
      example: typeof o.example === "string" ? o.example : "",
      tags: Array.isArray(o.tags) ? o.tags.filter((t): t is string => typeof t === "string") : typeof o.tags === "string" ? parseTags(o.tags) : [],
      deck: typeof o.deck === "string" ? o.deck : undefined,
      box: num(o.box), due: num(o.due), correct: num(o.correct), wrong: num(o.wrong),
      starred: o.starred === true,
    }];
  });
}

export default function WordsPage() {
  const { ready, words, addWord, updateWord, deleteWord, toggleStar, importWords, restoreDeck, resetProgress, clearDeck } = useStore();
  const [deck, setDeck] = useState<string>("gre-iba");
  const [q, setQ] = useState("");
  const [tag, setTag] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("newest");
  const [limit, setLimit] = useState(PAGE);
  const [editing, setEditing] = useState<Word | null>(null);
  const [bulk, setBulk] = useState("");
  const [notice, setNotice] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const deckInfo = DECKS.find((d) => d.id === deck) ?? DECKS[0];
  const deckWords = useMemo(() => words.filter((w) => deckOf(w) === deck), [words, deck]);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const w of words) c[deckOf(w)] = (c[deckOf(w)] ?? 0) + 1;
    return c;
  }, [words]);
  const deckStats = useMemo(() => {
    const now = Date.now();
    let due = 0, starred = 0, mastered = 0;
    for (const w of deckWords) {
      if (isDue(w, now)) due++;
      if (w.starred) starred++;
      if (isMastered(w)) mastered++;
    }
    return { due, starred, mastered };
  }, [deckWords]);
  const allTags = useMemo(() => Array.from(new Set(deckWords.flatMap((w) => w.tags))).sort(), [deckWords]);

  const shown = useMemo(() => {
    const needle = normalize(q);
    const now = Date.now();
    const list = deckWords.filter((w) => {
      if (tag && !w.tags.includes(tag)) return false;
      if (filter === "starred" && !w.starred) return false;
      if (filter === "due" && !isDue(w, now)) return false;
      if (filter === "weak" && !isWeak(w)) return false;
      if (filter === "new" && !isNew(w)) return false;
      if (filter === "mastered" && !isMastered(w)) return false;
      if (!needle) return true;
      return normalize(w.english).includes(needle) || normalize(w.bangla).includes(needle) || normalize(w.example).includes(needle);
    });
    if (sort === "az") list.sort((a, b) => a.english.localeCompare(b.english));
    if (sort === "weakest") list.sort((a, b) => a.box - b.box || b.wrong - a.wrong);
    return list;
  }, [deckWords, q, tag, filter, sort]);

  if (!ready) return <p className="muted">Opening your notebook…</p>;

  const builtinCount = BUILTIN_DECKS[deck as DeckId]?.length ?? 0;

  const exists = (english: string, bangla: string, ignoreId?: string) =>
    deckWords.some((w) => w.id !== ignoreId && wordKey(w.english, w.bangla) === wordKey(english, bangla));

  function switchDeck(id: string) {
    setDeck(id);
    setQ("");
    setTag("");
    setFilter("all");
    setLimit(PAGE);
    setNotice("");
  }

  function onAdd(v: WordInput) {
    if (exists(v.english, v.bangla)) return "This word and meaning are already in this list.";
    addWord(v, deck);
    setNotice(`Added "${v.english.trim()}" to ${deckInfo.label}.`);
    return null;
  }

  function onSaveEdit(v: WordInput) {
    if (!editing) return null;
    if (exists(v.english, v.bangla, editing.id)) return "Another entry in this list already has this word and meaning.";
    updateWord(editing.id, v);
    setNotice(`Saved "${v.english.trim()}".`);
    return null;
  }

  function onBulk() {
    const items = parseBulk(bulk);
    if (!items.length) {
      setNotice("Nothing to add. Write one pair per line, like: brave - সাহসী");
      return;
    }
    const { added, skipped } = importWords(items, deck);
    setNotice(`Added ${added} ${added === 1 ? "word" : "words"} to ${deckInfo.label}${skipped ? `, skipped ${skipped} duplicate or incomplete` : ""}.`);
    if (added) setBulk("");
  }

  async function onFile(file: File) {
    try {
      const text = await file.text();
      const items = file.name.toLowerCase().endsWith(".json") ? fromJSON(JSON.parse(text)) : fromRows(parseCSV(text));
      if (!items.length) {
        setNotice("No words found in that file. Use a CSV (english, bangla, pos, example, tags) or a JSON backup.");
        return;
      }
      const { added, skipped } = importWords(items, deck);
      setNotice(`Imported ${added} ${added === 1 ? "word" : "words"}${skipped ? `, skipped ${skipped} duplicate or incomplete` : ""}.`);
    } catch {
      setNotice("That file could not be read. Check that it is valid CSV or JSON.");
    }
    if (fileRef.current) fileRef.current.value = "";
  }

  const stamp = new Date().toISOString().slice(0, 10);

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: WORDS_CSS }} />
      <header className="wd-hero">
        <div>
          <h1>Vocabulary Notebook</h1>
          <p className="wd-hero-sub">
            {deckWords.length} {deckWords.length === 1 ? "word" : "words"} in <strong>{deckInfo.label}</strong>
          </p>
        </div>
        <div className="wd-hero-stats" aria-label="List summary">
          <span className="wd-stat-pill">{deckStats.due} due</span>
          <span className="wd-stat-pill">★ {deckStats.starred} starred</span>
          <span className="wd-stat-pill">✓ {deckStats.mastered} mastered</span>
        </div>
      </header>

      <div className="decktabs wd-decktabs" role="tablist" aria-label="Word lists">
        {DECKS.map((d) => (
          <button
            key={d.id}
            id={`tab-${d.id}`}
            type="button"
            role="tab"
            className="decktab"
            aria-selected={deck === d.id}
            aria-controls="deck-panel"
            onClick={() => switchDeck(d.id)}
          >
            {d.label}
            <span className="count">{counts[d.id] ?? 0}</span>
          </button>
        ))}
      </div>

      <div id="deck-panel" role="tabpanel" aria-labelledby={`tab-${deck}`}>
        <section className="panel wd-add-panel" aria-labelledby="add-h">
          <h2 id="add-h">Add a word to {deckInfo.label}</h2>
          <WordForm submitLabel="Add word" onSubmit={onAdd} />
          <details className="bulk">
            <summary>+ Paste many words at once</summary>
            <p className="muted" style={{ fontSize: 13.5, margin: "8px 0" }}>
              One pair per line: <code>brave - সাহসী</code>. You can also separate with a tab or <code>=</code>.
            </p>
            <textarea value={bulk} onChange={(e) => setBulk(e.target.value)} rows={5} aria-label="Words to add, one per line" />
            <div className="actions" style={{ marginTop: 10 }}>
              <button type="button" className="btn small primary" onClick={onBulk}>Add all</button>
            </div>
          </details>
        </section>

        {notice && <p className="notice wd-notice-banner" role="status" aria-live="polite">{notice}</p>}

        <section aria-labelledby="list-h">
          <div className="wd-list-head">
            <h2 id="list-h">Your list</h2>
            <span className="muted" style={{ fontSize: 13.5 }}>
              Showing {Math.min(shown.length, limit)} of {shown.length}
            </span>
          </div>

          <div className="toolbar wd-toolbar">
            <div className="field grow">
              <label htmlFor="q">Search</label>
              <input id="q" type="search" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} placeholder="English, Bangla, or example…" />
            </div>
            <div className="field">
              <label htmlFor="f">Show</label>
              <select id="f" value={filter} onChange={(e) => { setFilter(e.target.value as Filter); setLimit(PAGE); }}>
                <option value="all">All words</option>
                <option value="starred">Starred</option>
                <option value="due">Due for review</option>
                <option value="weak">Needs work</option>
                <option value="new">Not practiced yet</option>
                <option value="mastered">Mastered</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="t">Tag</label>
              <select id="t" value={tag} onChange={(e) => { setTag(e.target.value); setLimit(PAGE); }}>
                <option value="">Any tag</option>
                {allTags.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="s">Sort</label>
              <select id="s" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                <option value="newest">Original order</option>
                <option value="az">A to Z</option>
                <option value="weakest">Weakest first</option>
              </select>
            </div>
          </div>

          {deckWords.length === 0 ? (
            <div className="empty panel">
              {builtinCount > 0 ? (
                <>
                  <p style={{ marginTop: 0 }}>This list is empty.</p>
                  <div className="actions">
                    <button className="btn primary" onClick={() => setNotice(`Restored ${restoreDeck(deck)} words.`)}>Restore {deckInfo.label} list</button>
                  </div>
                </>
              ) : deck === "words-1000" ? (
                <p style={{ margin: 0 }}>No words here yet. Add words above, or use “Paste many words at once”.</p>
              ) : (
                <p style={{ margin: 0 }}>No words yet. Words you add yourself are kept here.</p>
              )}
            </div>
          ) : shown.length === 0 ? (
            <p className="empty">No words match these filters.</p>
          ) : (
            <ul className="wordlist wd-wordlist">
              {shown.slice(0, limit).map((w) => (
                <li key={w.id} className={w.starred ? "is-starred" : ""}>
                  <div className="wd-word-top">
                    <div>
                      <div className="w-main wd-word-main">
                        <span className="w-en">{w.english}</span>
                        {w.pos && <span className="pos">{w.pos}</span>}
                        <SpeakButton text={w.english} label="Hear" />
                      </div>
                      <div className="w-bn wd-word-bn" lang="bn">{w.bangla}</div>
                    </div>
                    <div className="w-actions wd-word-actions">
                      <button
                        className="btn small ghost wd-star-btn"
                        onClick={() => toggleStar(w.id)}
                        aria-pressed={w.starred}
                        aria-label={w.starred ? `Unstar ${w.english}` : `Star ${w.english}`}
                      >
                        {w.starred ? "★ Starred" : "☆ Star"}
                      </button>
                      <button className="btn small" onClick={() => setEditing(w)} aria-label={`Edit ${w.english}`}>Edit</button>
                      <button
                        className="btn small danger"
                        onClick={() => { if (confirm(`Delete "${w.english}"?`)) { deleteWord(w.id); setNotice(`Deleted "${w.english}".`); } }}
                        aria-label={`Delete ${w.english}`}
                      >
                        Delete
                      </button>
                    </div>
                  </div>

                  {(w.example || w.tags.length > 0 || w.synonyms.length > 0 || w.antonyms.length > 0 || w.note || w.box > 0) && (
                    <div className="w-meta wd-word-meta">
                      {w.example && <p className="muted ex">“{w.example}”</p>}
                      <p className="chips">
                        <span className="pips" role="img" aria-label={`Level ${w.box} of ${MAX_BOX}`}>
                          {Array.from({ length: MAX_BOX }, (_, i) => <i key={i} className={i < w.box ? "on" : ""} />)}
                        </span>
                        {w.tags.map((t) => <span key={t} className="chip">{t}</span>)}
                      </p>
                      {(w.synonyms.length > 0 || w.antonyms.length > 0) && (
                        <p className="muted" style={{ margin: "6px 0 0" }}>
                          {w.synonyms.length > 0 && <>Syn: {w.synonyms.join(", ")} </>}
                          {w.antonyms.length > 0 && <>Ant: {w.antonyms.join(", ")}</>}
                        </p>
                      )}
                      {w.note && <p className="note" style={{ margin: "6px 0 0" }}>📝 {w.note}</p>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}

          {shown.length > limit && (
            <div className="actions">
              <button className="btn" onClick={() => setLimit((l) => l + PAGE)}>Show more ({shown.length - limit} left)</button>
            </div>
          )}
        </section>

        <section className="panel wd-data-panel" aria-labelledby="data-h">
          <h2 id="data-h">Backup and import</h2>
          <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>
            Your words are saved in this browser only. Export a backup now and then.
          </p>
          <div className="wd-data-actions">
            <button className="btn small" onClick={() => download(`shobdo-khata-${stamp}.json`, JSON.stringify({ words }, null, 2), "application/json")}>Export backup (all lists, JSON)</button>
            <button className="btn small" onClick={() => download(`shobdo-khata-${deck}-${stamp}.csv`, toCSV(deckWords), "text/csv;charset=utf-8")}>Export CSV ({deckInfo.label})</button>
            <button className="btn small primary" onClick={() => fileRef.current?.click()}>Import file into {deckInfo.label}</button>
            <input ref={fileRef} type="file" accept=".csv,.json,text/csv,application/json" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
            {builtinCount > 0 && (
              <button className="btn small" onClick={() => setNotice(`Restored ${restoreDeck(deck)} missing words.`)}>Restore {deckInfo.label} list</button>
            )}
          </div>
          <div className="wd-danger-zone">
            <button className="btn small danger" onClick={() => { if (confirm("Reset levels, scores and streak for every word in every list? Your words stay.")) { resetProgress(); setNotice("Progress reset."); } }}>Reset progress (all lists)</button>
            <button className="btn small danger" onClick={() => { if (confirm(`Delete ALL words in ${deckInfo.label}? Export a backup first if you might need them.`)) { clearDeck(deck); setNotice(`All words in ${deckInfo.label} deleted.`); } }}>Delete all words in {deckInfo.label}</button>
          </div>
        </section>
      </div>

      <EditDialog word={editing} onClose={() => setEditing(null)} onSave={onSaveEdit} />
    </>
  );
}