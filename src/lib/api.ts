import type { Extension, TorBoxAccount } from "../types";

const BASE = import.meta.env.BASE_URL || "/";
const BUILTIN_MANIFESTS = [
  "https://island.clap.ing/api/extensions/anime-torrent-providers/nyaa/nyaa.json",
  "https://raw.githubusercontent.com/faddix/seanime-animetosho-new/main/animetosho-new.json",
];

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
  account?: TorBoxAccount | null;
  error?: string;
  unverified?: boolean;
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

function staticUserUrls(): string[] {
  return readLS<string[]>(USER_URLS_KEY, []).filter(
    (u) => typeof u === "string" && !BUILTIN_MANIFESTS.includes(u)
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
  const entries = [
    ...BUILTIN_MANIFESTS.map((url) => ({ url, builtin: true })),
    ...staticUserUrls().map((url) => ({ url, builtin: false })),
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
    const builtin = BUILTIN_MANIFESTS.includes(url);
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
  if (BUILTIN_MANIFESTS.includes(url)) {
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

/* ------------------------------ torbox verify ---------------------------- */

export async function verifyTorBoxKey(apiKey: string): Promise<VerifyResult> {
  if (staticMode === null) await probeBackend();

  if (!staticMode) {
    try {
      const res = await fetch(`${BASE}api/torbox/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey }),
      });
      const ct = res.headers.get("content-type") || "";
      if (ct.includes("json")) {
        const data = await res.json();
        if (!res.ok || !data.ok) return { ok: false, error: data.error || "TorBox rejected this key" };
        return { ok: true, account: data.account };
      }
      // Non-JSON (e.g. static host 404/405) -> fall back to direct attempt.
    } catch {
      /* fall through */
    }
  }

  // Static hosting: TorBox only sends CORS headers for torbox.app origins, so a
  // direct browser call is expected to be blocked. Try anyway in case that changes.
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    const res = await fetch("https://api.torbox.app/v1/api/user/me", {
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
    });
    clearTimeout(timer);
    const payload = await res.json().catch(() => null);
    if (!res.ok || payload?.success === false) {
      return { ok: false, error: payload?.detail || payload?.error || `TorBox rejected the key (HTTP ${res.status})` };
    }
    return { ok: true, account: payload?.data ?? payload };
  } catch {
    return {
      ok: false,
      unverified: true,
      error:
        "Key saved locally, but this static GitHub Pages build can't reach TorBox directly (TorBox blocks browser CORS from non-torbox.app origins). Run the app locally with `npm run dev` for live verification.",
    };
  }
}
