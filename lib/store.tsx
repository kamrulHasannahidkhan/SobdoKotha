import type { ImportItem, Word, WordInput } from "./types";
import { applyVocabSavvy } from "./vocab-savvy";
export function useStore() {
  return {
    ready: true,
    words: [] as Word[],
    addWord: (_i: WordInput, _deck: string) => {},
    updateWord: (_id: string, _i: WordInput) => {},
    deleteWord: (_id: string) => {},
    toggleStar: (_id: string) => {},
    importWords: (_items: ImportItem[], _deck: string) => ({ added: 0, skipped: 0 }),
    restoreDeck: (_deck: string) => 0,
    resetProgress: () => {},
    clearDeck: (_deck: string) => {},
  };
}
