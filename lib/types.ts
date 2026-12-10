export type Word = {
  id: string; english: string; bangla: string; pos: string;
  example: string; example2: string; example3: string;
  synonyms: string[]; antonyms: string[]; note: string; tags: string[];
  deck?: string; box: number; due: number; correct: number; wrong: number; starred: boolean; createdAt: number;
};
export type WordInput = Pick<Word, "english" | "bangla" | "pos" | "example" | "tags"> &
  Partial<Pick<Word, "example2" | "example3" | "synonyms" | "antonyms" | "note">>;
export type ImportItem = WordInput & Partial<Pick<Word, "box" | "due" | "correct" | "wrong" | "starred" | "deck">>;
