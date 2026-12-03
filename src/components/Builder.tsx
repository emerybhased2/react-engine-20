"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import {
  Code2,
  Download,
  Eye,
  Loader2,
  Monitor,
  Smartphone,
  Sparkles,
  SquareTerminal,
  Tablet,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChatMessage } from "@/components/ChatMessage";
import { Logo } from "@/components/Logo";
import { CodePanel, PreviewPanel, TerminalPanel, type Device } from "@/components/Panels";
import { PromptBox } from "@/components/PromptBox";
import { downloadProject } from "@/lib/exportZip";
import { getProject, saveProject, stripScreenshots, type Project } from "@/lib/store";

/** Latest state of each open project, read by the chat transport at send time. */
const live = new Map<string, Project>();

function makeTransport(projectId: string) {
  return new DefaultChatTransport({
    api: "/api/agent",
    prepareSendMessagesRequest: ({ messages }) => ({
      body: {
        messages: stripScreenshots(messages),
        projectId,
        model: live.get(projectId)?.model,
      },
    }),
  });
}

type Workspace =
  | { status: "booting" }
  | { status: "ready"; url: string }
  | { status: "error"; error: string };

export function Builder({ id }: { id: string }) {
  const [project, setProject] = useState<Project | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    const p = getProject(id);
    // localStorage is only readable after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (p) setProject(p);
    else setMissing(true);
  }, [id]);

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
  return <Session initial={project} />;
}

function Session({ initial }: { initial: Project }) {
  const [project, setProjectState] = useState(initial);
  live.set(initial.id, live.get(initial.id) ?? initial);
  const [workspace, setWorkspace] = useState<Workspace>({ status: "booting" });
  const [tab, setTab] = useState<"preview" | "code" | "terminal">("preview");
  const [device, setDevice] = useState<Device>("desktop");
  const [reloadKey, setReloadKey] = useState(0);
  const [files, setFiles] = useState<Record<string, string> | null>(null);
  const [filesLoading, setFilesLoading] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const setProject = useCallback((p: Project) => {
    live.set(p.id, p);
    setProjectState(p);
    saveProject(p);
  }, []);

  const [transport] = useState(() => makeTransport(initial.id));

  const { messages, sendMessage, status, stop, error } = useChat({
    id: initial.id,
    messages: initial.messages,
    transport,
  });
  const busy = status === "submitted" || status === "streaming";

  const loadFiles = useCallback(async () => {
    setFilesLoading(true);
    try {
      const res = await fetch(`/api/workspace?id=${initial.id}&files=1`);
      const data = await res.json();
      if (data.files) setFiles(data.files);
    } finally {
      setFilesLoading(false);
    }
  }, [initial.id]);

  // Boot the sandbox, then send the first prompt if this is a new project.
  const booted = useRef(false);
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    (async () => {
      try {
        const res = await fetch(`/api/workspace?id=${initial.id}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Failed to start workspace");
        setWorkspace({ status: "ready", url: data.url });
        const current = live.get(initial.id) ?? initial;
        const pending = current.pendingPrompt;
        if (pending) {
          setProject({ ...current, pendingPrompt: undefined });
          void sendMessage({ text: pending });
        }
      } catch (e) {
        setWorkspace({ status: "error", error: (e as Error).message });
      }
    })();
    // Runs once per session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial.id]);

  // Persist the conversation and refresh preview + files whenever a turn ends.
  const wasBusy = useRef(false);
  useEffect(() => {
    if (busy) {
      wasBusy.current = true;
      return;
    }
    if (wasBusy.current) {
      wasBusy.current = false;
      setProject({ ...(live.get(initial.id) ?? initial), messages });
      setReloadKey((k) => k + 1);
      void loadFiles();
    }
  }, [busy, messages, setProject, loadFiles, initial]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  function send(text: string) {
    if (busy || workspace.status !== "ready") return;
    void sendMessage({ text });
  }

  async function download() {
    const res = await fetch(`/api/workspace?id=${project.id}&files=1`);
    const data = await res.json();
    if (data.files) await downloadProject(project.name, data.files);
  }

  const pendingFirst = messages.length === 0 && Boolean(project.pendingPrompt);

  return (
    <div className="flex h-screen flex-col">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-zinc-800 px-4">
        <div className="flex min-w-0 items-center gap-3">
          <Logo />
          <span className="text-zinc-700">/</span>
          <input
            value={project.name}
            onChange={(e) => setProject({ ...project, name: e.target.value })}
            className="min-w-0 truncate rounded bg-transparent px-1 text-sm text-zinc-300 outline-none hover:bg-zinc-900 focus:bg-zinc-900"
          />
          <WorkspaceBadge workspace={workspace} busy={busy} />
        </div>
        <button
          onClick={download}
          disabled={workspace.status !== "ready"}
          className="flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-900 hover:bg-white disabled:opacity-30"
        >
          <Download className="size-3.5" /> Download
        </button>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="flex w-[420px] shrink-0 flex-col border-r border-zinc-800">
          <div className="scrollbar-thin flex-1 space-y-4 overflow-y-auto p-4">
            {pendingFirst && (
              <div className="ml-8 rounded-2xl rounded-tr-sm bg-zinc-800 px-3.5 py-2.5 text-sm whitespace-pre-wrap">
                {project.pendingPrompt}
              </div>
            )}
            {messages.map((m) => (
              <ChatMessage key={m.id} message={m} />
            ))}
            {(status === "submitted" || pendingFirst) && workspace.status !== "error" && (
              <div className="flex items-center gap-2 text-xs text-zinc-500">
                <Loader2 className="size-3.5 animate-spin" />
                {workspace.status === "booting" ? "Starting your workspace…" : "Thinking…"}
              </div>
            )}
            {workspace.status === "error" && <ErrorBox title="Workspace failed to start" message={workspace.error} />}
            {error && <ErrorBox title="Something went wrong" message={error.message} />}
            <div ref={chatEndRef} />
          </div>
          <div className="p-3">
            <PromptBox
              size="sm"
              onSubmit={send}
              busy={busy}
              onStop={stop}
              model={project.model}
              onModelChange={(model) => setProject({ ...project, model })}
              placeholder={messages.length ? "Ask for a change…" : "Describe your app…"}
            />
          </div>
        </aside>

        <section className="flex min-w-0 flex-1 flex-col bg-zinc-950">
          <div className="flex h-11 shrink-0 items-center justify-between border-b border-zinc-800 px-3">
            <div className="flex rounded-lg bg-zinc-900 p-0.5">
              {(
                [
                  ["preview", Eye],
                  ["code", Code2],
                  ["terminal", SquareTerminal],
                ] as const
              ).map(([t, Icon]) => (
                <button
                  key={t}
                  onClick={() => {
                    setTab(t);
                    if (t === "code" && !files && workspace.status === "ready") void loadFiles();
                  }}
                  className={`flex items-center gap-1.5 rounded-md px-3 py-1 text-xs capitalize transition ${
                    tab === t ? "bg-zinc-700 text-white" : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Icon className="size-3.5" />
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
              </div>
            )}
          </div>

          <div className="relative min-h-0 flex-1">
            <div className={`absolute inset-0 ${tab === "preview" ? "" : "invisible"}`}>
              {workspace.status === "ready" ? (
                <PreviewPanel
                  url={workspace.url}
                  reloadKey={reloadKey}
                  device={device}
                  onReload={() => setReloadKey((k) => k + 1)}
                />
              ) : (
                <Placeholder
                  text={workspace.status === "booting" ? "Starting a fresh workspace…" : "Workspace unavailable"}
                  spin={workspace.status === "booting"}
                />
              )}
            </div>
            {tab === "code" && (
              <div className="absolute inset-0">
                <CodePanel files={files} loading={filesLoading} onRefresh={loadFiles} />
              </div>
            )}
            {tab === "terminal" && (
              <div className="absolute inset-0">
                <TerminalPanel projectId={project.id} messages={messages} />
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function WorkspaceBadge({ workspace, busy }: { workspace: Workspace; busy: boolean }) {
  const [label, color] =
    workspace.status === "booting"
      ? ["Booting", "bg-amber-400"]
      : workspace.status === "error"
        ? ["Offline", "bg-red-500"]
        : busy
          ? ["Working", "bg-rose-400 animate-pulse"]
          : ["Live", "bg-emerald-400"];
  return (
    <span className="hidden items-center gap-1.5 rounded-full border border-zinc-800 px-2 py-0.5 text-[11px] text-zinc-400 sm:flex">
      <span className={`size-1.5 rounded-full ${color}`} />
      {label}
    </span>
  );
}

function ErrorBox({ title, message }: { title: string; message: string }) {
  return (
    <div className="rounded-lg border border-red-900/60 bg-red-950/40 px-3 py-2 text-xs text-red-300">
      <div className="font-medium">{title}</div>
      <div className="mt-1 break-words text-red-300/80">{message}</div>
    </div>
  );
}

function Placeholder({ text, spin }: { text: string; spin: boolean }) {
  return (
    <div className="grid h-full place-items-center">
      <div className="flex flex-col items-center gap-4 text-zinc-500">
        <div className="relative size-16">
          <div className="absolute inset-0 animate-glow rounded-2xl bg-gradient-to-br from-orange-400 via-rose-500 to-violet-600 opacity-60 blur-xl" />
          <div className="relative grid size-16 place-items-center rounded-2xl border border-zinc-800 bg-zinc-900">
            {spin ? <Loader2 className="size-6 animate-spin text-zinc-300" /> : <Sparkles className="size-6 text-zinc-300" />}
          </div>
        </div>
        <p className="text-sm">{text}</p>
      </div>
    </div>
  );
}
