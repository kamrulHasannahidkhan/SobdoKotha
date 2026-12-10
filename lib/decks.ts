import type { WordInput } from "./types";
export type DeckId = "gre-iba" | "words-1000" | "mine";
export const DECKS: { id: DeckId; label: string }[] = [
  { id: "gre-iba", label: "GRE / IBA" },
  { id: "words-1000", label: "1000 Words" },
  { id: "mine", label: "My words" },
];
export const BUILTIN_DECKS: Partial<Record<DeckId, WordInput[]>> = { "gre-iba": [], "words-1000": [] };
export const deckOf = (w: { deck?: string }): string => w.deck ?? "mine";
