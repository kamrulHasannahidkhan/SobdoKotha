"use client";
export function SpeakButton({ text, label = "Hear it" }: { text: string; label?: string }) {
  return <button type="button" aria-label={`${label}: ${text}`}>{label}</button>;
}
