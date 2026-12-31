import type {
  DebridAccount,
  DebridProviderId,
  DebridPublicSettings,
  Extension,
} from "../types";

const BASE = import.meta.env.BASE_URL || "/";

// Every extension is mirrored into this repo under /extensions and listed in
// marketplace.json. Reading that catalog means adding or removing an extension
// only requires editing marketplace.json (plus the mirrored files).
const FALLBACK_MANIFESTS = [
  "https://raw.githubusercontent.com/Trancezzzz/anime-market/refs/heads/main/extensions/nyaa/manifest.json",
  "https://raw.githubusercontent.com/Trancezzzz/anime-market/refs/heads/main/extensions/animetosho-new/manifest.json",
  "https://raw.githubusercontent.com/Trancezzzz/anime-market/refs/heads/main/extensions/custom-list-mapper/manifest.json",
  "https://raw.githubusercontent.com/Trancezzzz/anime-market/refs/heads/main/extensions/aniworld/manifest.json",
  "https://raw.githubusercontent.com/Trancezzzz/anime-market/refs/heads/main/extensions/anitoast/manifest.json",
  "https://raw.githubusercontent.com/Trancezzzz/anime-market/refs/heads/main/extensions/kaa/manifest.json",
  "https://raw.githubusercontent.com/Trancezzzz/anime-market/refs/heads/main/extensions/anicrush/manifest.json",
  "https://raw.githubusercontent.com/Trancezzzz/anime-market/refs/heads/main/extensions/animo/manifest.json",
  "https://raw.githubusercontent.com/Trancezzzz/anime-market/refs/heads/main/extensions/anineko/manifest.json",
  "https://raw.githubusercontent.com/Trancezzzz/anime-market/refs/heads/main/extensions/anipm/manifest.json",
  "https://raw.githubusercontent.com/Trancezzzz/anime-market/refs/heads/main/extensions/aniwatchtv/manifest.json",
  "https://raw.githubusercontent.com/Trancezzzz/anime-market/refs/heads/main/extensions/hianime/manifest.json",
  "https://raw.githubusercontent.com/Trancezzzz/anime-market/refs/heads/main/extensions/senshi/manifest.json",
  "https://raw.githubusercontent.com/Trancezzzz/anime-market/refs/heads/main/extensions/sudatchi/manifest.json",
];

let builtinManifests: string[] | null = null;

async function getBuiltinManifests(force = false): Promise<string[]> {
  if (builtinManifests && !force) return builtinManifests;
  try {
    const catalog = await fetchJsonTimed(`${BASE}marketplace.json`);
    if (Array.isArray(catalog)) {
      const urls = catalog
        .map((e: any) => (typeof e?.manifestURI === "string" ? e.manifestURI.trim() : ""))
        .filter(Boolean);
      if (urls.length) {
        builtinManifests = urls;
        return urls;
      }
    }
  } catch {
    /* fall back to the baked list below */
  }
  builtinManifests = FALLBACK_MANIFESTS;
  return builtinManifests;
}

const LS_PREFIX = "nyxmarket.v1.";
const USER_URLS_KEY = LS_PREFIX + "userManifests";
const CACHE_KEY = LS_PREFIX + "manifestCache";
const CACHE_TTL = 5 * 60 * 1000;

export interface CatalogResult {
  extensions: Extension[];
  errors: Array<{ url: string; error: string }>;
  staticMode: boolean;
}

export interface VerifyResult {
  ok: boolean;
  account?: DebridAccount | null;
  error?: string;
  unverified?: boolean;
  provider?: DebridProviderId | string;
}

let staticMode: boolean | null = null;

function readLS<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function writeLS(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

/* ----------------------------- normalization ----------------------------- */

function normalizeManifest(raw: any, sourceUrl: string, builtin: boolean): Extension {
  if (!raw || typeof raw !== "object") throw new Error("Manifest is not a JSON object");
  const id = String(raw.id || "").trim();
  const name = String(raw.name || "").trim();
  if (!id) throw new Error("Manifest is missing required field: id");
  if (!name) throw new Error("Manifest is missing required field: name");
  return {
    id,
    name,
    description: raw.description || "",
    version: raw.version || "0.0.0",
    author: raw.author || "Unknown",
    type: raw.type || "extension",
    language: raw.language || "",
    lang: raw.lang || "",
    semverConstraint: raw.semverConstraint || "",
    icon: raw.icon || "",
    manifestURI: raw.manifestURI || sourceUrl,
    payloadURI: raw.payloadURI || "",
    userConfig: {
      version: raw.userConfig?.version ?? 1,
      requiresConfig: Boolean(raw.userConfig?.requiresConfig),
      fields: Array.isArray(raw.userConfig?.fields) ? raw.userConfig.fields : [],
    },
    _sourceUrl: sourceUrl,
    builtin,
  };
}

async function fetchJsonTimed(url: string, timeoutMs = 15000): Promise<any> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`Manifest request failed (HTTP ${res.status})`);
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      throw new Error("Manifest URL did not return valid JSON");
    }
  } finally {
    clearTimeout(timer);
  }
}

/* ----------------------------- backend probe ----------------------------- */

async function probeBackend(): Promise<boolean> {
  try {
    const res = await fetch(`${BASE}api/extensions`, { headers: { Accept: "application/json" } });
    const ct = res.headers.get("content-type") || "";
    staticMode = !(res.ok && ct.includes("json"));
  } catch {
    staticMode = true;
  }
  return !staticMode;
}

export function isStaticMode() {
  return staticMode === true;
}

/* ----------------------------- static catalog ---------------------------- */

function staticUserUrls(builtin: string[]): string[] {
  return readLS<string[]>(USER_URLS_KEY, []).filter(
    (u) => typeof u === "string" && !builtin.includes(u)
  );
}

function readCache(): Record<string, { at: number; manifest: Extension }> {
  return readLS(CACHE_KEY, {});
}

async function loadStaticManifest(
  url: string,
  builtin: boolean,
  force: boolean
): Promise<Extension> {
  const cache = readCache();
  const hit = cache[url];
  if (!force && hit && Date.now() - hit.at < CACHE_TTL) return hit.manifest;

  try {
    const raw = await fetchJsonTimed(url);
    const manifest = normalizeManifest(raw, url, builtin);
    cache[url] = { at: Date.now(), manifest };
    writeLS(CACHE_KEY, cache);
    return manifest;
  } catch (err) {
    if (hit) return hit.manifest; // offline fallback: stale cache
    throw err;
  }
}

async function loadStaticCatalog(force = false): Promise<CatalogResult> {
  const builtin = await getBuiltinManifests(force);
  const entries = [
    ...builtin.map((url) => ({ url, builtin: true })),
    ...staticUserUrls(builtin).map((url) => ({ url, builtin: false })),
  ];
  const settled = await Promise.allSettled(
    entries.map((e) => loadStaticManifest(e.url, e.builtin, force))
  );
  const extensions: Extension[] = [];
  const errors: CatalogResult["errors"] = [];
  settled.forEach((r, i) => {
    if (r.status === "fulfilled") extensions.push(r.value);
    else errors.push({ url: entries[i].url, error: (r.reason as Error)?.message || String(r.reason) });
  });
  return { extensions, errors, staticMode: true };
}

/* ------------------------------- public api ------------------------------ */

export async function loadCatalog(force = false): Promise<CatalogResult> {
  const hasBackend = await probeBackend();
  if (!hasBackend) return loadStaticCatalog(force);

  try {
    if (force) {
      await fetch(`${BASE}api/extensions/refresh`, { method: "POST" }).catch(() => {});
    }
    const res = await fetch(`${BASE}api/extensions`, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error("bad status");
    const data = await res.json();
    return {
      extensions: (data.extensions || []).map((e: Extension) => ({ ...e })),
      errors: data.errors || [],
      staticMode: false,
    };
  } catch {
    staticMode = true;
    return loadStaticCatalog(force);
  }
}

export async function addExtension(url: string): Promise<{ ok: boolean; extension?: Extension; error?: string }> {
  if (staticMode === null) await probeBackend();

  if (!staticMode) {
    try {
      const res = await fetch(`${BASE}api/extensions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ manifestURI: url }),
      });
      const data = await res.json();
      if (!res.ok) return { ok: false, error: data.error || "Failed to add extension" };
      return { ok: true, extension: data.extension };
    } catch {
      /* fall through to static */
    }
  }

  // Static mode: fetch + validate directly in the browser, persist URL locally.
  try {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) {
      return { ok: false, error: "Only http(s) URLs are allowed" };
    }
    const raw = await fetchJsonTimed(url);
    const builtinList = await getBuiltinManifests();
    const builtin = builtinList.includes(url);
    const ext = normalizeManifest(raw, url, builtin);
    if (!builtin) {
      const urls = readLS<string[]>(USER_URLS_KEY, []);
      if (!urls.includes(url)) {
        urls.push(url);
        writeLS(USER_URLS_KEY, urls);
      }
    }
    const cache = readCache();
    cache[url] = { at: Date.now(), manifest: ext };
    writeLS(CACHE_KEY, cache);
    return { ok: true, extension: ext };
  } catch (err) {
    return { ok: false, error: (err as Error)?.message || "Could not load manifest" };
  }
}

export async function removeExtension(url: string): Promise<{ ok: boolean; error?: string }> {
  const builtin = await getBuiltinManifests();
  if (builtin.includes(url)) {
    return { ok: false, error: "Built-in extensions cannot be removed" };
  }
  if (staticMode === null) await probeBackend();

  if (!staticMode) {
    try {
      const res = await fetch(`${BASE}api/extensions`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ manifestURI: url }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        return { ok: false, error: data.error || "Could not remove extension" };
      }
      return { ok: true };
    } catch {
      /* fall through */
    }
  }

  writeLS(
    USER_URLS_KEY,
    readLS<string[]>(USER_URLS_KEY, []).filter((u) => u !== url)
  );
  const cache = readCache();
  delete cache[url];
  writeLS(CACHE_KEY, cache);
  return { ok: true };
}

/* ----------------------------- torbox verify ---------------------------- */

export interface SeanimeStatus {
  available: boolean; // the Anime Market Node backend exposes /api/seanime
  reachable: boolean; // a Seanime server answered
  serverUrl?: string;
  version?: string;
  versionName?: string;
  serverHasPassword?: boolean;
  passwordConfigured?: boolean;
  os?: string;
  clientDevice?: string;
  serverReady?: boolean;
  user?: string | null;
  error?: string;
}

export interface SeanimeExtension {
  id: string;
  name: string;
  version: string;
  type: string;
  author?: string;
  manifestURI?: string;
  description?: string;
  code?: string;
  reason?: string;
}

export interface SeanimeInstalled {
  extensions: SeanimeExtension[];
  disabled: SeanimeExtension[];
  invalid: SeanimeExtension[];
}

async function jsonFetch(url: string, init?: RequestInit): Promise<any> {
  const res = await fetch(url, init);
  const ct = res.headers.get("content-type") || "";
  if (!ct.includes("json")) return { __nonJson: true, ok: res.ok, status: res.status };
  const data = await res.json().catch(() => ({}));
  return { ...data, __ok: res.ok, __status: res.status };
}

export async function getSeanimeStatus(): Promise<SeanimeStatus> {
  try {
    const data = await jsonFetch(`${BASE}api/seanime/status`, { headers: { Accept: "application/json" } });
    if (data.__nonJson) {
      return {
        available: false,
        reachable: false,
        error: "Direct local-server control needs the Node backend (run `npm run dev` locally instead of the static Pages build).",
      };
    }
    return {
      available: true,
      reachable: Boolean(data.reachable),
      serverUrl: data.serverUrl,
      version: data.version,
      versionName: data.versionName,
      serverHasPassword: data.serverHasPassword,
      passwordConfigured: data.passwordConfigured,
      os: data.os,
      clientDevice: data.clientDevice,
      serverReady: data.serverReady,
      user: data.user,
      error: data.error,
    };
  } catch {
    return { available: false, reachable: false, error: "Backend unavailable" };
  }
}

export async function getSeanimeInstalled(): Promise<SeanimeInstalled | null> {
  try {
    const data = await jsonFetch(`${BASE}api/seanime/extensions`, { headers: { Accept: "application/json" } });
    if (data.__nonJson || !data.__ok) return null;
    return {
      extensions: data.extensions || [],
      disabled: data.disabled || [],
      invalid: data.invalid || [],
    };
  } catch {
    return null;
  }
}

export interface SeanimeActionResult {
  ok: boolean;
  error?: string;
  granted?: boolean;
  grantError?: string;
}

export async function seanimeInstall(id: string): Promise<SeanimeActionResult> {
  try {
    const data = await jsonFetch(`${BASE}api/seanime/install`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    if (data.__nonJson) return { ok: false, error: "Local server proxy unavailable" };
    if (!data.__ok) return { ok: false, error: data.error || "Seanime could not install this extension" };
    return { ok: true, granted: data.granted, grantError: data.grantError };
  } catch {
    return { ok: false, error: "Could not reach local server" };
  }
}

export async function seanimeGrantPermissions(id: string): Promise<SeanimeActionResult> {
  try {
    const data = await jsonFetch(`${BASE}api/seanime/grant-permissions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    if (data.__nonJson) return { ok: false, error: "Local server proxy unavailable" };
    if (!data.__ok) return { ok: false, error: data.error || "Seanime could not grant plugin permissions" };
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not reach local server" };
  }
}

export async function seanimeUninstall(id: string): Promise<SeanimeActionResult> {
  try {
    const data = await jsonFetch(`${BASE}api/seanime/uninstall`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    if (data.__nonJson) return { ok: false, error: "Local server proxy unavailable" };
    if (!data.__ok) return { ok: false, error: data.error || "Seanime could not uninstall this extension" };
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not reach local server" };
  }
}

export async function seanimeSaveConfig(
  id: string,
  version: number,
  values: Record<string, string>
): Promise<SeanimeActionResult> {
  try {
    const data = await jsonFetch(`${BASE}api/seanime/config`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, version, values }),
    });
    if (data.__nonJson) return { ok: false, error: "Local server proxy unavailable" };
    if (!data.__ok) return { ok: false, error: data.error || "Seanime rejected this configuration" };
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not reach local server" };
  }
}

/* ---------------------------- Seanime debrid ---------------------------- */

export interface SeanimeDebridResult {
  available: boolean;
  exists: boolean;
  settings: DebridPublicSettings | null;
  error?: string;
}

export async function getSeanimeDebrid(): Promise<SeanimeDebridResult> {
  try {
    const data = await jsonFetch(`${BASE}api/seanime/debrid`, {
      headers: { Accept: "application/json" },
    });
    if (data.__nonJson) {
      return { available: false, exists: false, settings: null, error: "Local backend unavailable" };
    }
    if (!data.__ok) {
      return {
        available: true,
        exists: false,
        settings: null,
        error: data.error || "Could not read Seanime debrid settings",
      };
    }
    return {
      available: true,
      exists: Boolean(data.exists),
      settings: data.settings || null,
    };
  } catch {
    return { available: false, exists: false, settings: null, error: "Backend unavailable" };
  }
}

export interface SaveSeanimeDebridInput {
  provider: DebridProviderId | "";
  apiKey?: string;
  clearKey?: boolean;
  enabled: boolean;
  includeDebridStreamInLibrary: boolean;
  streamAutoSelect: boolean;
  streamPreferredResolution: string;
}

export async function saveSeanimeDebrid(
  input: SaveSeanimeDebridInput
): Promise<{ ok: boolean; settings?: DebridPublicSettings; error?: string }> {
  try {
    const data = await jsonFetch(`${BASE}api/seanime/debrid`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (data.__nonJson) return { ok: false, error: "Local server proxy unavailable" };
    if (!data.__ok) return { ok: false, error: data.error || "Seanime rejected the debrid settings" };
    return { ok: true, settings: data.settings };
  } catch {
    return { ok: false, error: "Could not reach local server" };
  }
}

export async function verifySeanimeSavedDebrid(): Promise<{
  ok: boolean;
  account?: DebridAccount | null;
  error?: string;
}> {
  try {
    const data = await jsonFetch(`${BASE}api/seanime/debrid/verify-saved`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    if (data.__nonJson) return { ok: false, error: "Local server proxy unavailable" };
    if (!data.__ok) return { ok: false, error: data.error || "Could not verify the saved debrid key" };
    return { ok: true, account: data.account ?? null };
  } catch {
    return { ok: false, error: "Could not reach local server" };
  }
}

/* ------------------------------ debrid verify ---------------------------- */

export async function verifyDebridKey(
  provider: DebridProviderId,
  apiKey: string
): Promise<VerifyResult> {
  if (staticMode === null) await probeBackend();

  if (!staticMode) {
    try {
      const res = await fetch(`${BASE}api/debrid/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, apiKey }),
      });
      const ct = res.headers.get("content-type") || "";
      if (ct.includes("json")) {
        const data = await res.json();
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || "The debrid provider rejected this key" };
        }
        return { ok: true, account: data.account ?? null, provider };
      }
      // Non-JSON (e.g. static host 404/405) -> fall back to saved/unverified.
    } catch {
      /* fall through */
    }
  }

  return {
    ok: false,
    unverified: true,
    provider,
    error:
      "Key saved locally, but live verification and Seanime sync need the Node backend (run `npm run dev`). On the static Pages build you can still save the key here or set it in Seanime → Settings → Debrid Service.",
  };
}

// Backwards-compatible export.
export async function verifyTorBoxKey(apiKey: string): Promise<VerifyResult> {
  return verifyDebridKey("torbox", apiKey);
}
