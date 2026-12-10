import type { Word } from "./types";
export const uid = () => Math.random().toString(36).slice(2);
export function normalize(s: string) {
  return s.normalize("NFC").replace(/[\u200c\u200d]/g, "").toLowerCase().replace(/[.,!?;:'"()[\]{}।]/g, "").replace(/\s+/g, " ").trim();
}
export function parseTags(text: string): string[] {
  return Array.from(new Set(text.split(/[,;]/).map((t) => t.trim().toLowerCase()).filter(Boolean)));
}
export function wordKey(english: string, bangla: string) { return `${normalize(english)}|${normalize(bangla)}`; }
export function toCSV(words: Word[]) { return words.map((w) => w.english).join("\n"); }
export function parseCSV(text: string): string[][] { return text.split("\n").map((l) => l.split(",")); }
export function download(filename: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a"); a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url);
}
