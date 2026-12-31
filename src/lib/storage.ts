import type { ExtensionConfig } from "../types";

const PREFIX = "nyxmarket.v1.";

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw == null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* storage unavailable */
  }
}

export const store = {
  getInstalled: () => read<Record<string, boolean>>("installed", {}),
  setInstalled: (v: Record<string, boolean>) => write("installed", v),

  getConfigs: () => read<Record<string, ExtensionConfig>>("configs", {}),
  setConfigs: (v: Record<string, ExtensionConfig>) => write("configs", v),

  getTorBoxKey: () => read<string>("torbox.key", ""),
  setTorBoxKey: (v: string) => write("torbox.key", v),
};

export type { ExtensionConfig };
