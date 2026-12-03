"use client";

import type { UIMessage } from "ai";
import { ExternalLink, FileCode2, Loader2, RotateCw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { isToolPart } from "./ChatMessage";

export const DEVICES = { desktop: "100%", tablet: "820px", mobile: "390px" } as const;
export type Device = keyof typeof DEVICES;

export function PreviewPanel({
  url,
  reloadKey,
  device,
  onReload,
}: {
  url: string;
  reloadKey: number;
  device: Device;
  onReload: () => void;
}) {
  const [path, setPath] = useState("/");
  const [draft, setDraft] = useState("/");

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-zinc-800 px-3 py-1.5">
        <button onClick={onReload} className="rounded p-1 text-zinc-500 hover:text-zinc-200" title="Reload">
          <RotateCw className="size-3.5" />
        </button>
        <form
          className="flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            setPath(draft.startsWith("/") ? draft : `/${draft}`);
            onReload();
          }}
        >
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="w-full rounded-md bg-zinc-900 px-2.5 py-1 font-mono text-xs text-zinc-300 outline-none focus:ring-1 focus:ring-zinc-700"
          />
        </form>
        <a
          href={url + path}
          target="_blank"
          rel="noreferrer"
          className="rounded p-1 text-zinc-500 hover:text-zinc-200"
          title="Open in new tab"
        >
          <ExternalLink className="size-3.5" />
        </a>
      </div>
      <div className="flex min-h-0 flex-1 justify-center bg-zinc-900/40">
        <iframe
          key={reloadKey}
          src={url + path}
          title="App preview"
          className="h-full border-0 bg-white transition-[width] duration-300"
          style={{ width: DEVICES[device], maxWidth: "100%" }}
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
        />
      </div>
    </div>
  );
}

export function CodePanel({
  files,
  loading,
  onRefresh,
}: {
  files: Record<string, string> | null;
  loading: boolean;
  onRefresh: () => void;
}) {
  const paths = useMemo(
    () =>
      Object.keys(files ?? {}).sort((a, b) => {
        const da = a.split("/").length;
        const db = b.split("/").length;
        return a.startsWith("src/") === b.startsWith("src/") ? da - db || a.localeCompare(b) : a.startsWith("src/") ? -1 : 1;
      }),
    [files],
  );
  const [selected, setSelected] = useState<string>("src/App.jsx");
  const current = files?.[selected] !== undefined ? selected : paths[0];
  const code = current ? files?.[current] ?? "" : "";

  if (!files) {
    return (
      <div className="grid h-full place-items-center text-sm text-zinc-500">
        {loading ? <Loader2 className="size-5 animate-spin" /> : "No files yet."}
      </div>
    );
  }

  return (
    <div className="flex h-full">
      <nav className="scrollbar-thin flex w-60 shrink-0 flex-col overflow-y-auto border-r border-zinc-800 p-2">
        <button
          onClick={onRefresh}
          className="mb-2 flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-900 hover:text-zinc-200"
        >
          <RotateCw className={`size-3 ${loading ? "animate-spin" : ""}`} /> Refresh files
        </button>
        {paths.map((p) => (
          <button
            key={p}
            onClick={() => setSelected(p)}
            className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left font-mono text-xs ${
              p === current ? "bg-zinc-800 text-white" : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
            }`}
          >
            <FileCode2 className="size-3.5 shrink-0" />
            <span className="truncate">{p}</span>
          </button>
        ))}
      </nav>
      <div className="scrollbar-thin min-w-0 flex-1 overflow-auto">
        <pre className="p-4 font-mono text-[12.5px] leading-relaxed">
          {code.split("\n").map((line, i) => (
            <div key={i} className="flex">
              <span className="w-10 shrink-0 pr-4 text-right text-zinc-600 select-none">{i + 1}</span>
              <span className="whitespace-pre text-zinc-200">{line}</span>
            </div>
          ))}
        </pre>
      </div>
    </div>
  );
}

type Entry = { id: string; who: "agent" | "you"; command: string; output: string; exitCode: number | null | undefined; running: boolean };

export function TerminalPanel({ projectId, messages }: { projectId: string; messages: UIMessage[] }) {
  const [mine, setMine] = useState<(Entry & { at: number })[]>([]);
  const [input, setInput] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  const agentEntries: Entry[] = useMemo(() => {
    const out: Entry[] = [];
    for (const m of messages) {
      for (const p of m.parts) {
        if (!isToolPart(p) || p.type !== "tool-run_command") continue;
        const o = (p.output ?? {}) as { stdout?: string; stderr?: string; exitCode?: number | null };
        out.push({
          id: p.toolCallId,
          who: "agent",
          command: String(p.input?.command ?? ""),
          output: p.state === "output-error" ? p.errorText ?? "" : [o.stdout, o.stderr].filter(Boolean).join("\n"),
          exitCode: o.exitCode,
          running: p.state === "input-streaming" || p.state === "input-available",
        });
      }
    }
    return out;
  }, [messages]);

  const entries = [...agentEntries, ...mine];

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [entries.length]);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    const command = input.trim();
    if (!command) return;
    setInput("");
    const id = crypto.randomUUID();
    setMine((m) => [...m, { id, who: "you", command, output: "", exitCode: null, running: true, at: Date.now() }]);
    try {
      const res = await fetch("/api/workspace/exec", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: projectId, command }),
      });
      const r = await res.json();
      setMine((m) =>
        m.map((x) =>
          x.id === id
            ? { ...x, running: false, exitCode: r.exitCode ?? 1, output: r.error ?? [r.stdout, r.stderr].filter(Boolean).join("\n") }
            : x,
        ),
      );
    } catch (err) {
      setMine((m) => m.map((x) => (x.id === id ? { ...x, running: false, exitCode: 1, output: String(err) } : x)));
    }
  }

  return (
    <div className="flex h-full flex-col bg-black font-mono text-[12px]">
      <div className="scrollbar-thin flex-1 overflow-y-auto p-4">
        {entries.length === 0 && <p className="text-zinc-600">Commands run by Kiln or by you appear here.</p>}
        {entries.map((e) => (
          <div key={e.id} className="mb-3">
            <div className="flex gap-2">
              <span className={e.who === "agent" ? "text-rose-400" : "text-emerald-400"}>
                {e.who === "agent" ? "kiln" : "you"} $
              </span>
              <span className="text-zinc-100">{e.command}</span>
              {e.running && <Loader2 className="size-3.5 animate-spin text-zinc-500" />}
            </div>
            {e.output && <pre className="mt-1 whitespace-pre-wrap text-zinc-400">{e.output}</pre>}
            {!e.running && e.exitCode !== undefined && e.exitCode !== null && e.exitCode !== 0 && (
              <div className="text-red-400">exit {e.exitCode}</div>
            )}
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <form onSubmit={run} className="flex items-center gap-2 border-t border-zinc-800 px-4 py-2">
        <span className="text-emerald-400">$</span>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Run a command in the project, e.g. npm install zustand"
          className="flex-1 bg-transparent text-zinc-100 outline-none placeholder:text-zinc-600"
        />
      </form>
    </div>
  );
}
