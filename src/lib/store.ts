export type ChatMessage =
  | { id: string; role: "user"; text: string }
  | {
      id: string;
      role: "assistant";
      raw: string;
      status: "streaming" | "done" | "error";
      error?: string;
      /** Project files right after this message was applied, for restoring. */
      snapshot?: Record<string, string>;
      snapshotDeps?: Record<string, string>;
    };

export type Project = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  model: string;
  files: Record<string, string>;
  deps: Record<string, string>;
  messages: ChatMessage[];
};

const KEY = "kiln:projects";

function readAll(): Record<string, Project> {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, Project>) {
  localStorage.setItem(KEY, JSON.stringify(all));
}

export function listProjects(): Project[] {
  return Object.values(readAll()).sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getProject(id: string): Project | null {
  return readAll()[id] ?? null;
}

export function saveProject(p: Project) {
  const all = readAll();
  all[p.id] = { ...p, updatedAt: Date.now() };
  writeAll(all);
}

export function deleteProject(id: string) {
  const all = readAll();
  delete all[id];
  writeAll(all);
}

export function newId(): string {
  return crypto.randomUUID().slice(0, 8);
}

export function createProject(prompt: string, model: string): Project {
  const p: Project = {
    id: newId(),
    name: nameFromPrompt(prompt),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    model,
    files: {},
    deps: {},
    messages: [{ id: newId(), role: "user", text: prompt }],
  };
  saveProject(p);
  return p;
}

function nameFromPrompt(prompt: string): string {
  const words = prompt.replace(/[^\w\s-]/g, "").trim().split(/\s+/).slice(0, 5);
  const name = words.join(" ");
  return name ? name[0].toUpperCase() + name.slice(1) : "Untitled app";
}
