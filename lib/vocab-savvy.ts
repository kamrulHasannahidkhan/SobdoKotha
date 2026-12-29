import type { Word } from "./types";
import { VOCAB_SAVVY_RAW } from "./data/vocab-savvy";
import { makeWord, normalize } from "./utils";

type Entry = { english: string; bangla: string; synonyms: string[]; antonyms: string[] };

function parse(raw: string): Entry[] {
  const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 5);
  const out: Entry[] = [];
  for (const line of raw.split("\n")) {
    const t = line.trim();
    if (!t) continue;
    const [english, bangla = "", syn = "", ant = ""] = t.split("|").map((s) => s.trim());
    if (!english || !bangla) continue;
    out.push({ english, bangla, synonyms: list(syn), antonyms: list(ant) });
  }
  return out;
}

export const VOCAB_SAVVY = parse(VOCAB_SAVVY_RAW);

const DECK = "words-1000";
const MARK = "vocab-savvy:v1";

/**
 * Runs once. For the 1000 Words list: fills in synonyms and antonyms on words
 * you already have (anything you wrote yourself is kept), and adds the words
 * from the Vocab Savvy list that are missing, at the end of the list.
 */
export function applyVocabSavvy(state: { words: Word[]; seeded: string[] }) {
  if (state.seeded.includes(MARK)) return state;
  const words = [...state.words];
  const index = new Map<string, number>();
  words.forEach((w, i) => {
    if ((w.deck ?? "mine") === DECK) index.set(normalize(w.english), i);
  });
  const added: Word[] = [];
  for (const e of VOCAB_SAVVY) {
    const i = index.get(normalize(e.english));
    if (i !== undefined) {
      const w = words[i];
      words[i] = {
        ...w,
        synonyms: w.synonyms && w.synonyms.length > 0 ? w.synonyms : e.synonyms,
        antonyms: w.antonyms && w.antonyms.length > 0 ? w.antonyms : e.antonyms,
      };
    } else {
      added.push({
        ...makeWord({ english: e.english, bangla: e.bangla, pos: "", example: "", tags: [], synonyms: e.synonyms, antonyms: e.antonyms }),
        deck: DECK,
      });
    }
  }
  return { words: [...words, ...added], seeded: [...state.seeded, MARK] };
}
