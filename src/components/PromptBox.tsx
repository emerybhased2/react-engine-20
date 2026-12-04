"use client";

import { ArrowUp, Loader2, Square } from "lucide-react";
import { useState } from "react";
import { PROVIDER_LABELS, type ModelOption, type Provider } from "@/lib/models";
import { effectiveModel, useModels } from "@/lib/useModels";

type Props = {
  onSubmit: (text: string) => void;
  model: string;
  onModelChange: (id: string) => void;
  placeholder?: string;
  busy?: boolean;
  onStop?: () => void;
  size?: "lg" | "sm";
  initial?: string;
};

export function PromptBox({
  onSubmit,
  model,
  onModelChange,
  placeholder = "Describe the app you want to build…",
  busy,
  onStop,
  size = "lg",
  initial = "",
}: Props) {
  const [text, setText] = useState(initial);

  function submit() {
    const t = text.trim();
    if (!t || busy) return;
    onSubmit(t);
    setText("");
  }

  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-3 shadow-2xl shadow-black/40 backdrop-blur focus-within:border-zinc-600">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
        }}
        rows={size === "lg" ? 4 : 3}
        placeholder={placeholder}
        className="w-full resize-none bg-transparent px-1 text-[15px] leading-relaxed text-zinc-100 outline-none placeholder:text-zinc-500"
      />
      <div className="mt-2 flex items-center justify-between gap-2">
        <ModelSelect value={model} onChange={onModelChange} />
        {busy && onStop ? (
          <button
            onClick={onStop}
            className="grid size-9 place-items-center rounded-xl bg-zinc-100 text-zinc-900 hover:bg-white"
            title="Stop"
          >
            <Square className="size-3.5 fill-current" />
          </button>
        ) : (
          <button
            onClick={submit}
            disabled={!text.trim() || busy}
            className="grid size-9 place-items-center rounded-xl bg-zinc-100 text-zinc-900 transition hover:bg-white disabled:opacity-30"
            title="Send (Enter)"
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-4" />}
          </button>
        )}
      </div>
    </div>
  );
}

function ModelSelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const data = useModels();
  const current = effectiveModel(value, data) ?? value;
  const groups = new Map<Provider, ModelOption[]>();
  for (const m of data?.models ?? []) groups.set(m.provider, [...(groups.get(m.provider) ?? []), m]);

  return (
    <select
      value={current}
      onChange={(e) => onChange(e.target.value)}
      disabled={!data}
      className="max-w-[60%] rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-300 outline-none hover:border-zinc-700"
    >
      {!data && <option value={current}>Loading models…</option>}
      {[...groups].map(([provider, models]) => (
        <optgroup key={provider} label={provider === "gateway" ? `${PROVIDER_LABELS.gateway} (needs credit)` : PROVIDER_LABELS[provider]}>
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
              {m.free ? " · free" : ""}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
