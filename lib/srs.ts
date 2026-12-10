import type { Word } from "./types";
export const MAX_BOX = 5;
export const isDue = (w: Word, now = Date.now()) => w.due <= now;
export const isNew = (w: Word) => w.correct + w.wrong === 0;
export const isMastered = (w: Word) => w.box >= 4;
export const isWeak = (w: Word) => w.wrong > 0 && (w.wrong >= w.correct || w.box <= 1);
