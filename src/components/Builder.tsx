"use client";

import {
  SandpackLayout,
  SandpackPreview,
  SandpackProvider,
  useSandpack,
} from "@codesandbox/sandpack-react";
import {
  AlertTriangle,
  Check,
  Code2,
  Download,
  Eye,
  FileCode2,
  Loader2,
  Monitor,
  RotateCcw,
  RotateCw,
  Smartphone,
  Sparkles,
  Tablet,
  Wand2,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Logo } from "@/components/Logo";
import { PromptBox } from "@/components/PromptBox";
import { downloadProject } from "@/lib/exportZip";
import { parseOutput } from "@/lib/parse";
import { getProject, newId, saveProject, type ChatMessage, type Project } from "@/lib/store";

const BASE_STYLES = `body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }\n`;
const DEVICES = { desktop: "100%", tablet: "820px", mobile: "390px" } as const;
type Device = keyof typeof DEVICES;

export function Builder({ id }: { id: string }) {
  const [project, setProject] = useState<Project | null>(null);
  const [missing, setMissing] = useState(false);
  const [stream, setStream] = useState<string | null>(null);
  const [tab, setTab] = useState<"preview" | "code">("preview");
  const [device, setDevice] = useState<Device>("desktop");
  const [selected, setSelected] = useState<string>("/App.js");
  const [previewKey, setPreviewKey] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const startedRef = useRef(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const busy = stream !== null;

  const update = useCallback((p: Project) => {
    saveProject(p);
    setProject(p);
  }, []);

  const run = useCallback(
    async (base: Project, request: string) => {
      const assistantId = newId();
      const history = base.messages
        .filter((m): m is Extract<ChatMessage, { role: "user" }> => m.role === "user")
        .map((m) => m.text)
        .slice(0, -1);
      let working: Project = {
        ...base,
        messages: [
          ...base.messages,
          { id: assistantId, role: "assistant", raw: "", status: "streaming" },
        ],
      };
      update(working);
      setStream("");
      setTab((t) => (Object.keys(base.files).length === 0 ? "code" : t));

      const controller = new AbortController();
      abortRef.current = controller;
      let raw = "";
      let error: string | undefined;

      try {
        const res = await fetch("/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            request,
            files: base.files,
            history,
            model: base.model,
          }),
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          throw new Error((await res.text()) || `Request failed (${res.status})`);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let last = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          raw += decoder.decode(value, { stream: true });
          const now = performance.now();
          if (now - last > 60) {
            last = now;
            setStream(raw);
            const writing = parseOutput(raw).writing;
            if (writing) setSelected(writing);
          }
        }
        if (!raw.trim()) {
          error =
            "The model returned nothing. Check that AI_GATEWAY_API_KEY is set (or the app is deployed on Vercel) and try again.";
        }
      } catch (e) {
        if ((e as Error).name !== "AbortError") error = (e as Error).message;
      }

      const parsed = parseOutput(raw);
      const files = { ...base.files };
      // Only apply files that finished, unless the user stopped mid-file.
      for (const path of Object.keys(parsed.files)) {
        if (parsed.done.includes(path)) files[path] = parsed.files[path];
      }
      for (const path of parsed.deletes) delete files[path];
      const deps = { ...base.deps, ...parsed.deps };

      working = {
        ...working,
        files,
        deps,
        messages: working.messages.map((m) =>
          m.id === assistantId
            ? {
                id: assistantId,
                role: "assistant",
                raw,
                status: error ? "error" : "done",
                error,
                snapshot: files,
                snapshotDeps: deps,
              }
            : m,
        ),
      };
      update(working);
      setStream(null);
      abortRef.current = null;
      if (parsed.done.length > 0) {
        setPreviewKey((k) => k + 1);
        setTab("preview");
        if (!files[selected]) setSelected("/App.js");
      }
    },
    [update, selected],
  );

  // Load the project, and start the first build if it has not run yet.
  useEffect(() => {
    const p = getProject(id);
    if (!p) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMissing(true);
      return;
    }
    setProject(p);
    const lastMsg = p.messages[p.messages.length - 1];
    if (!startedRef.current && lastMsg?.role === "user") {
      startedRef.current = true;
      void run(p, lastMsg.text);
    }
    // Run once per project id; `run` is intentionally not a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ block: "end" });
  }, [project?.messages.length, stream]);

  function send(text: string) {
    if (!project || busy) return;
    const next: Project = {
      ...project,
      messages: [...project.messages, { id: newId(), role: "user", text }],
    };
    update(next);
    void run(next, text);
  }

  function restore(msg: Extract<ChatMessage, { role: "assistant" }>) {
    if (!project || !msg.snapshot) return;
    update({ ...project, files: msg.snapshot, deps: msg.snapshotDeps ?? project.deps });
    setPreviewKey((k) => k + 1);
  }

  const live = useMemo(() => (stream !== null ? parseOutput(stream) : null), [stream]);
  const shownFiles = useMemo(
    () => ({ ...(project?.files ?? {}), ...(live?.files ?? {}) }),
    [project?.files, live],
  );

  if (missing) {
    return (
      <div className="grid min-h-screen place-items-center text-zinc-400">
        <div className="text-center">
          <p>This project doesn&apos;t exist on this device.</p>
          <Link href="/" className="mt-3 inline-block text-zinc-100 underline">
            Start a new one
          </Link>
        </div>
      </div>
    );
  }
  if (!project) return <div className="min-h-screen" />;

  const hasFiles = Object.keys(project.files).length > 0;
  const sandpackFiles = {
    "/styles.css": BASE_STYLES,
    ...project.files,
  };

  return (
    <div className="flex h-screen flex-col">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-zinc-800 px-4">
        <div className="flex min-w-0 items-center gap-3">
          <Logo />
          <span className="text-zinc-700">/</span>
          <input
            value={project.name}
            onChange={(e) => update({ ...project, name: e.target.value })}
            className="min-w-0 truncate rounded bg-transparent px-1 text-sm text-zinc-300 outline-none hover:bg-zinc-900 focus:bg-zinc-900"
          />
        </div>
        <button
          onClick={() => downloadProject(project.name, project.files, project.deps)}
          disabled={!hasFiles}
          className="flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-900 hover:bg-white disabled:opacity-30"
        >
          <Download className="size-3.5" /> Download
        </button>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Chat */}
        <aside className="flex w-[400px] shrink-0 flex-col border-r border-zinc-800">
          <div className="scrollbar-thin flex-1 space-y-4 overflow-y-auto p-4">
            {project.messages.map((m) =>
              m.role === "user" ? (
                <div key={m.id} className="ml-8 rounded-2xl rounded-tr-sm bg-zinc-800 px-3.5 py-2.5 text-sm whitespace-pre-wrap">
                  {m.text}
                </div>
              ) : (
                <AssistantMessage
                  key={m.id}
                  msg={m.status === "streaming" ? { ...m, raw: stream ?? "" } : m}
                  onRestore={() => restore(m)}
                  canRestore={m.snapshot !== undefined && JSON.stringify(m.snapshot) !== JSON.stringify(project.files)}
                />
              ),
            )}
            <div ref={chatEndRef} />
          </div>
          <div className="p-3">
            <PromptBox
              size="sm"
              onSubmit={send}
              busy={busy}
              onStop={() => abortRef.current?.abort()}
              model={project.model}
              onModelChange={(model) => update({ ...project, model })}
              placeholder={hasFiles ? "Ask for a change…" : "Describe your app…"}
            />
          </div>
        </aside>

        {/* Workspace */}
        <section className="flex min-w-0 flex-1 flex-col bg-zinc-950">
          <div className="flex h-11 shrink-0 items-center justify-between border-b border-zinc-800 px-3">
            <div className="flex rounded-lg bg-zinc-900 p-0.5">
              {(["preview", "code"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={`flex items-center gap-1.5 rounded-md px-3 py-1 text-xs capitalize transition ${
                    tab === t ? "bg-zinc-700 text-white" : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {t === "preview" ? <Eye className="size-3.5" /> : <Code2 className="size-3.5" />}
                  {t}
                </button>
              ))}
            </div>
            {tab === "preview" && (
              <div className="flex items-center gap-1">
                {(
                  [
                    ["desktop", Monitor],
                    ["tablet", Tablet],
                    ["mobile", Smartphone],
                  ] as const
                ).map(([d, Icon]) => (
                  <button
                    key={d}
                    onClick={() => setDevice(d)}
                    title={d}
                    className={`rounded-md p-1.5 ${device === d ? "bg-zinc-800 text-white" : "text-zinc-500 hover:text-zinc-200"}`}
                  >
                    <Icon className="size-4" />
                  </button>
                ))}
                <button
                  onClick={() => setPreviewKey((k) => k + 1)}
                  title="Reload preview"
                  className="ml-1 rounded-md p-1.5 text-zinc-500 hover:text-zinc-200"
                >
                  <RotateCw className="size-4" />
                </button>
              </div>
            )}
          </div>

          <div className="relative min-h-0 flex-1">
            {/* Preview stays mounted so switching tabs doesn't rebuild it. */}
            <div className={`absolute inset-0 ${tab === "preview" ? "" : "invisible"}`}>
              {hasFiles ? (
                <SandpackProvider
                  key={previewKey}
                  template="react"
                  theme="dark"
                  files={sandpackFiles}
                  customSetup={{ dependencies: project.deps }}
                  options={{ externalResources: ["https://cdn.tailwindcss.com"] }}
                  style={{ height: "100%" }}
                >
                  <div className="flex h-full justify-center bg-zinc-900/40 p-0">
                    <div
                      className="relative h-full transition-[width] duration-300"
                      style={{ width: DEVICES[device], maxWidth: "100%" }}
                    >
                      <SandpackLayout
                        style={{ height: "100%", border: 0, borderRadius: 0 }}
                      >
                        <SandpackPreview
                          style={{ height: "100%" }}
                          showOpenInCodeSandbox={false}
                          showRefreshButton={false}
                        />
                      </SandpackLayout>
                      <ErrorFixer onFix={(err) => send(`The preview shows this error, please fix it:\n\n${err}`)} disabled={busy} />
                    </div>
                  </div>
                </SandpackProvider>
              ) : (
                <EmptyPreview busy={busy} />
              )}
            </div>

            {tab === "code" && (
              <CodeView
                files={shownFiles}
                selected={shownFiles[selected] !== undefined ? selected : Object.keys(shownFiles)[0]}
                onSelect={setSelected}
                writing={live?.writing ?? null}
              />
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function AssistantMessage({
  msg,
  onRestore,
  canRestore,
}: {
  msg: Extract<ChatMessage, { role: "assistant" }>;
  onRestore: () => void;
  canRestore: boolean;
}) {
  const parsed = parseOutput(msg.raw);
  const paths = Object.keys(parsed.files);
  const streaming = msg.status === "streaming";

  return (
    <div className="space-y-2.5 text-sm">
      <div className="flex items-center gap-2 text-xs text-zinc-500">
        <Sparkles className="size-3.5 text-rose-400" /> Kiln
      </div>
      {parsed.plan ? (
        <p className="leading-relaxed text-zinc-200">{parsed.plan}</p>
      ) : streaming ? (
        <p className="flex items-center gap-2 text-zinc-400">
          <Loader2 className="size-3.5 animate-spin" /> Thinking…
        </p>
      ) : null}

      {(paths.length > 0 || parsed.deletes.length > 0) && (
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-2">
          {paths.map((p) => {
            const done = parsed.done.includes(p);
            return (
              <div key={p} className="flex items-center gap-2 px-1.5 py-1 font-mono text-xs text-zinc-400">
                {done ? (
                  <Check className="size-3.5 text-emerald-400" />
                ) : streaming ? (
                  <Loader2 className="size-3.5 animate-spin text-zinc-500" />
                ) : (
                  <AlertTriangle className="size-3.5 text-amber-400" />
                )}
                <span className={done ? "" : "text-zinc-200"}>{p.slice(1)}</span>
              </div>
            );
          })}
          {parsed.deletes.map((p) => (
            <div key={p} className="px-1.5 py-1 font-mono text-xs text-zinc-500 line-through">
              {p.slice(1)}
            </div>
          ))}
        </div>
      )}

      {parsed.summary && (
        <p className="leading-relaxed whitespace-pre-wrap text-zinc-300">{parsed.summary}</p>
      )}
      {!streaming && !parsed.plan && !parsed.summary && paths.length === 0 && msg.raw && (
        <p className="leading-relaxed whitespace-pre-wrap text-zinc-300">{msg.raw}</p>
      )}

      {msg.status === "error" && (
        <div className="rounded-lg border border-red-900/60 bg-red-950/40 px-3 py-2 text-xs text-red-300">
          {msg.error}
        </div>
      )}
      {msg.status === "done" && canRestore && (
        <button
          onClick={onRestore}
          className="flex items-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-200"
        >
          <RotateCcw className="size-3" /> Restore this version
        </button>
      )}
    </div>
  );
}

function ErrorFixer({ onFix, disabled }: { onFix: (err: string) => void; disabled: boolean }) {
  const { sandpack } = useSandpack();
  const err = sandpack.error?.message;
  if (!err) return null;
  return (
    <div className="absolute inset-x-4 bottom-4 z-10 flex items-start gap-3 rounded-xl border border-red-900/60 bg-zinc-950/95 p-3 text-xs shadow-2xl backdrop-blur">
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-red-400" />
      <pre className="max-h-24 flex-1 overflow-auto font-mono whitespace-pre-wrap text-red-300">{err}</pre>
      <button
        onClick={() => onFix(err)}
        disabled={disabled}
        className="flex shrink-0 items-center gap-1.5 rounded-lg bg-zinc-100 px-3 py-1.5 font-medium text-zinc-900 hover:bg-white disabled:opacity-40"
      >
        <Wand2 className="size-3.5" /> Fix with AI
      </button>
    </div>
  );
}

function EmptyPreview({ busy }: { busy: boolean }) {
  return (
    <div className="grid h-full place-items-center">
      <div className="flex flex-col items-center gap-4 text-zinc-500">
        <div className="relative size-16">
          <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-orange-400 via-rose-500 to-violet-600 opacity-60 blur-xl animate-glow" />
          <div className="relative grid size-16 place-items-center rounded-2xl border border-zinc-800 bg-zinc-900">
            {busy ? <Loader2 className="size-6 animate-spin text-zinc-300" /> : <Sparkles className="size-6 text-zinc-300" />}
          </div>
        </div>
        <p className="text-sm">{busy ? "Building your app…" : "Your app will appear here."}</p>
      </div>
    </div>
  );
}

function CodeView({
  files,
  selected,
  onSelect,
  writing,
}: {
  files: Record<string, string>;
  selected: string | undefined;
  onSelect: (p: string) => void;
  writing: string | null;
}) {
  const paths = Object.keys(files).sort((a, b) => {
    const da = a.split("/").length;
    const db = b.split("/").length;
    return da - db || a.localeCompare(b);
  });
  const code = selected ? files[selected] ?? "" : "";
  const preRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (writing && writing === selected && preRef.current) {
      preRef.current.scrollTop = preRef.current.scrollHeight;
    }
  }, [code, writing, selected]);

  if (paths.length === 0) return <EmptyPreview busy={writing !== null} />;

  return (
    <div className="absolute inset-0 flex">
      <nav className="scrollbar-thin w-56 shrink-0 overflow-y-auto border-r border-zinc-800 p-2">
        {paths.map((p) => (
          <button
            key={p}
            onClick={() => onSelect(p)}
            className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left font-mono text-xs ${
              p === selected ? "bg-zinc-800 text-white" : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
            }`}
          >
            {p === writing ? (
              <Loader2 className="size-3.5 shrink-0 animate-spin" />
            ) : (
              <FileCode2 className="size-3.5 shrink-0" />
            )}
            <span className="truncate">{p.slice(1)}</span>
          </button>
        ))}
      </nav>
      <div ref={preRef} className="scrollbar-thin min-w-0 flex-1 overflow-auto">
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
