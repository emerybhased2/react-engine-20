"use client";

import { useEffect, useState } from "react";
import { splitModelId, type ModelOption } from "./models";

type ModelsResponse = { models: ModelOption[]; defaultModel: string };

let request: Promise<ModelsResponse> | null = null;

function load(): Promise<ModelsResponse> {
  request ??= fetch("/api/models")
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json() as Promise<ModelsResponse>;
    })
    .catch((e) => {
      request = null;
      throw e;
    });
  return request;
}

/** Models this deployment offers (fetched once per page load). */
export function useModels(): ModelsResponse | null {
  const [data, setData] = useState<ModelsResponse | null>(null);
  useEffect(() => {
    let alive = true;
    load()
      .then((d) => alive && setData(d))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return data;
}

/** The id to show/send for a stored choice: itself if still offered, otherwise the default. */
export function effectiveModel(id: string | undefined, data: ModelsResponse | null): string | undefined {
  if (!data) return id;
  if (id) {
    const { provider, model } = splitModelId(id);
    const normalized = `${provider}:${model}`;
    if (data.models.some((m) => m.id === normalized)) return normalized;
  }
  return data.defaultModel;
}
