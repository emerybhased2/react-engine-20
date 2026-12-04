"use client";

import { Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "@/components/Logo";
import { PromptBox } from "@/components/PromptBox";
import { effectiveModel, useModels } from "@/lib/useModels";
import { createProject, deleteProject, listProjects, type Project } from "@/lib/store";

const EXAMPLES = [
  "A habit tracker with streaks, a weekly heatmap and dark mode",
  "A landing page for a specialty coffee subscription",
  "A kanban board with drag and drop and labels",
  "A personal finance dashboard with charts",
  "A recipe finder with filters and a favorites list",
  "A pomodoro timer with ambient sound toggles",
];

export default function Home() {
  const router = useRouter();
  const models = useModels();
  // The user's pick, if any; otherwise the deployment's default (first free model available).
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const model = effectiveModel(picked, models) ?? "";
  const [projects, setProjects] = useState<Project[]>([]);

  useEffect(() => {
    // localStorage is only readable after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setProjects(listProjects());
  }, []);

  function start(prompt: string) {
    const p = createProject(prompt, model);
    router.push(`/project/${p.id}`);
  }

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden">
      <div className="pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[900px] -translate-x-1/2 rounded-full bg-gradient-to-r from-orange-500/25 via-rose-500/25 to-violet-600/25 blur-3xl animate-glow" />

      <header className="relative z-10 flex items-center justify-between px-6 py-4">
        <Logo />
        <a
          href="#projects"
          className="text-sm text-zinc-400 transition hover:text-zinc-100"
        >
          Your projects
        </a>
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-3xl flex-1 flex-col items-center px-6 pt-20 pb-16">
        <span className="mb-5 rounded-full border border-zinc-800 bg-zinc-900/60 px-3 py-1 text-xs text-zinc-400">
          Prompt → live app in under a minute
        </span>
        <h1 className="text-center text-4xl font-semibold tracking-tight text-balance sm:text-6xl">
          What do you want to{" "}
          <span className="bg-gradient-to-r from-orange-300 via-rose-400 to-violet-400 bg-clip-text text-transparent">
            build
          </span>
          ?
        </h1>
        <p className="mt-4 max-w-xl text-center text-zinc-400">
          Describe an app or website. Kiln writes the code, runs it live, and
          keeps refining it as you chat.
        </p>

        <div className="mt-10 w-full">
          <PromptBox onSubmit={start} model={model} onModelChange={setPicked} />
        </div>

        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {EXAMPLES.map((e) => (
            <button
              key={e}
              onClick={() => start(e)}
              className="rounded-full border border-zinc-800 bg-zinc-900/50 px-3 py-1.5 text-xs text-zinc-400 transition hover:border-zinc-600 hover:text-zinc-100"
            >
              {e}
            </button>
          ))}
        </div>

        {projects.length > 0 && (
          <section id="projects" className="mt-20 w-full">
            <h2 className="mb-4 text-sm font-medium text-zinc-400">Recent projects</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {projects.map((p) => (
                <div
                  key={p.id}
                  className="group relative rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 transition hover:border-zinc-600"
                >
                  <Link href={`/project/${p.id}`} className="absolute inset-0" />
                  <div className="font-medium">{p.name}</div>
                  <div className="mt-1 text-xs text-zinc-500">
                    {p.messages.filter((m) => m.role === "user").length} prompts ·{" "}
                    {new Date(p.updatedAt).toLocaleString()}
                  </div>
                  <button
                    onClick={() => {
                      deleteProject(p.id);
                      setProjects(listProjects());
                    }}
                    className="absolute top-3 right-3 z-10 rounded-md p-1.5 text-zinc-500 opacity-0 transition group-hover:opacity-100 hover:bg-zinc-800 hover:text-red-400"
                    title="Delete project"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
