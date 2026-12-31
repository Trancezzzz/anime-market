import type { DebridProviderId, ExtensionConfig } from "../types";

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

export interface LocalDebridSettings {
  provider: DebridProviderId | "";
  apiKey: string;
  enabled: boolean;
  includeDebridStreamInLibrary: boolean;
  streamAutoSelect: boolean;
  streamPreferredResolution: string;
}

const EMPTY_DEBRID: LocalDebridSettings = {
  provider: "",
  apiKey: "",
  enabled: false,
  includeDebridStreamInLibrary: false,
  streamAutoSelect: false,
  streamPreferredResolution: "",
};

function getDebrid(): LocalDebridSettings {
  const saved = read<Partial<LocalDebridSettings> | null>("debrid.v1", null);
  if (saved && typeof saved === "object") {
    return { ...EMPTY_DEBRID, ...saved };
  }
  // Migrate the old TorBox-only key.
  const legacyKey = read<string>("torbox.key", "");
  if (legacyKey) {
    return {
      ...EMPTY_DEBRID,
      provider: "torbox",
      apiKey: legacyKey,
      enabled: true,
    };
  }
  return { ...EMPTY_DEBRID };
}

export const store = {
  getInstalled: () => read<Record<string, boolean>>("installed", {}),
  setInstalled: (v: Record<string, boolean>) => write("installed", v),

  getConfigs: () => read<Record<string, ExtensionConfig>>("configs", {}),
  setConfigs: (v: Record<string, ExtensionConfig>) => write("configs", v),

  getDebrid,
  setDebrid: (v: LocalDebridSettings) => write("debrid.v1", v),
};

export type { ExtensionConfig };
