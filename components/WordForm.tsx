"use client";
import type { WordInput } from "@/lib/types";
export function WordForm(props: { initial?: WordInput; submitLabel: string; onSubmit: (v: WordInput) => string | null; onCancel?: () => void }) {
  return <form onSubmit={(e) => { e.preventDefault(); props.onSubmit({ english: "a", bangla: "b", pos: "", example: "", tags: [] }); }}><button>{props.submitLabel}</button></form>;
}
