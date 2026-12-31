import express from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isProd = process.env.NODE_ENV === "production";
const PORT = Number(process.env.PORT || 5173);
// Bind on all interfaces by default so an iPhone on the same Wi-Fi can open the
// app at http://<pc-lan-ip>:5173 (set HOST=127.0.0.1 to keep it local-only).
const HOST = process.env.HOST || "0.0.0.0";

// Optional integration with a running Seanime server (desktop app, or the
// Seanime Server (Mobile) app on iOS/Android which listens on 127.0.0.1:43211).
const SEANIME_URL = (process.env.SEANIME_URL || "http://127.0.0.1:43211").replace(/\/+$/, "");
const SEANIME_PASSWORD = process.env.SEANIME_PASSWORD || "";
// Seanime's UI authenticates with sha256(password) in X-Seanime-Token.
const SEANIME_TOKEN = SEANIME_PASSWORD
  ? crypto.createHash("sha256").update(SEANIME_PASSWORD).digest("hex")
  : "";

const app = express();
app.use(express.json({ limit: "1mb" }));

/* ------------------------------------------------------------------ */
/*  Catalog storage                                                    */
/* ------------------------------------------------------------------ */

const BUILTIN_MANIFESTS = [
  "https://island.clap.ing/api/extensions/anime-torrent-providers/nyaa/nyaa.json",
  "https://raw.githubusercontent.com/faddix/seanime-animetosho-new/main/animetosho-new.json",
];

const DATA_DIR = path.join(__dirname, "data");
const USER_EXT_FILE = path.join(DATA_DIR, "user-extensions.json");

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readUserManifests() {
  ensureDataDir();
  if (!fs.existsSync(USER_EXT_FILE)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(USER_EXT_FILE, "utf8"));
    return Array.isArray(parsed) ? parsed.filter((u) => typeof u === "string") : [];
  } catch {
    return [];
  }
}

function writeUserManifests(list) {
  ensureDataDir();
  fs.writeFileSync(USER_EXT_FILE, JSON.stringify([...new Set(list)], null, 2), "utf8");
}

/* ------------------------------------------------------------------ */
/*  Manifest fetching (with short TTL cache)                           */
/* ------------------------------------------------------------------ */

const manifestCache = new Map(); // url -> { at, manifest }
const MANIFEST_TTL_MS = 5 * 60 * 1000;

function normalizeManifest(raw, sourceUrl) {
  if (!raw || typeof raw !== "object") throw new Error("Manifest is not a JSON object");
  const id = String(raw.id || "").trim();
  const name = String(raw.name || "").trim();
  if (!id) throw new Error("Manifest is missing required field: id");
  if (!name) throw new Error("Manifest is missing required field: name");
  if (!raw.userConfig || typeof raw.userConfig !== "object") {
    raw.userConfig = { version: 1, requiresConfig: false, fields: [] };
  }
  if (!Array.isArray(raw.userConfig.fields)) raw.userConfig.fields = [];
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
    userConfig: raw.userConfig,
    _sourceUrl: sourceUrl,
  };
}

async function fetchManifest(url) {
  const cached = manifestCache.get(url);
  if (cached && Date.now() - cached.at < MANIFEST_TTL_MS) return cached.manifest;

  let parsedUrl;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new Error("Invalid URL");
  }
  if (!["http:", "https:"].includes(parsedUrl.protocol)) {
    throw new Error("Only http(s) URLs are allowed");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(parsedUrl, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
      redirect: "follow",
    });
    if (!res.ok) throw new Error(`Manifest request failed (HTTP ${res.status})`);
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error("Manifest URL did not return valid JSON");
    }
    const manifest = normalizeManifest(json, url);
    manifestCache.set(url, { at: Date.now(), manifest });
    return manifest;
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ */
/*  API routes                                                         */
/* ------------------------------------------------------------------ */

app.get("/api/extensions", async (_req, res) => {
  const builtin = BUILTIN_MANIFESTS.map((url) => ({ url, builtin: true }));
  const user = readUserManifests()
    .filter((url) => !BUILTIN_MANIFESTS.includes(url))
    .map((url) => ({ url, builtin: false }));

  const results = await Promise.allSettled(
    [...builtin, ...user].map(async (entry) => {
      const manifest = await fetchManifest(entry.url);
      return { ...manifest, builtin: entry.builtin };
    })
  );

  const extensions = [];
  const errors = [];
  results.forEach((r, i) => {
    const entry = [...builtin, ...user][i];
    if (r.status === "fulfilled") extensions.push(r.value);
    else errors.push({ url: entry.url, error: r.reason?.message || String(r.reason) });
  });

  res.json({ extensions, errors });
});

app.post("/api/extensions", async (req, res) => {
  const url = typeof req.body?.manifestURI === "string" ? req.body.manifestURI.trim() : "";
  if (!url) return res.status(400).json({ error: "manifestURI is required" });

  try {
    const manifest = await fetchManifest(url);
    if (!BUILTIN_MANIFESTS.includes(url)) {
      const list = readUserManifests();
      if (!list.includes(url)) {
        list.push(url);
        writeUserManifests(list);
      }
    }
    res.json({ extension: { ...manifest, builtin: BUILTIN_MANIFESTS.includes(url) } });
  } catch (err) {
    res.status(400).json({ error: err?.message || "Could not load manifest" });
  }
});

app.delete("/api/extensions", (req, res) => {
  const url = typeof req.body?.manifestURI === "string" ? req.body.manifestURI.trim() : "";
  if (!url) return res.status(400).json({ error: "manifestURI is required" });
  if (BUILTIN_MANIFESTS.includes(url)) {
    return res.status(400).json({ error: "Built-in extensions cannot be removed" });
  }
  writeUserManifests(readUserManifests().filter((u) => u !== url));
  manifestCache.delete(url);
  res.json({ ok: true });
});

app.post("/api/extensions/refresh", (req, res) => {
  const url = typeof req.body?.manifestURI === "string" ? req.body.manifestURI.trim() : "";
  if (url) manifestCache.delete(url);
  else manifestCache.clear();
  res.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/*  TorBox key verification                                            */
/* ------------------------------------------------------------------ */

app.post("/api/torbox/verify", async (req, res) => {
  const apiKey = typeof req.body?.apiKey === "string" ? req.body.apiKey.trim() : "";
  if (!apiKey) return res.status(400).json({ ok: false, error: "API key is required" });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const upstream = await fetch("https://api.torbox.app/v1/api/user/me", {
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
      },
    });
    const text = await upstream.text();
    let payload = null;
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { raw: text.slice(0, 500) };
    }

    if (!upstream.ok || payload?.success === false) {
      const detail =
        payload?.detail ||
        payload?.error ||
        `TorBox rejected the key (HTTP ${upstream.status})`;
      return res.status(upstream.status === 401 ? 401 : 400).json({
        ok: false,
        error: String(detail),
        code: payload?.error || null,
        status: upstream.status,
      });
    }

    res.json({ ok: true, account: payload?.data ?? payload });
  } catch (err) {
    const aborted = err?.name === "AbortError";
    res.status(502).json({
      ok: false,
      error: aborted ? "TorBox request timed out" : "Could not reach TorBox API",
    });
  } finally {
    clearTimeout(timer);
  }
});

/* ------------------------------------------------------------------ */
/*  Local Seanime server proxy                                         */
/* ------------------------------------------------------------------ */

function seanimeOrigin() {
  try {
    return new URL(SEANIME_URL).origin;
  } catch {
    return SEANIME_URL;
  }
}

async function seanimeRequest(pathname, { method = "GET", body, timeout = 25000 } = {}) {
  const origin = seanimeOrigin();
  const headers = {
    Accept: "application/json",
    // Seanime only allows privileged extension management from a trusted
    // local origin or with a server password. Server-side we can present both.
    Origin: origin,
    Referer: `${origin}/`,
  };
  if (SEANIME_TOKEN) headers["X-Seanime-Token"] = SEANIME_TOKEN;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(`${SEANIME_URL}${pathname}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* non-JSON */
    }
    return { ok: res.ok, status: res.status, json, text };
  } finally {
    clearTimeout(timer);
  }
}

function seanimeError(result, fallback) {
  const msg = result?.json?.error || result?.json?.message || fallback;
  return { error: String(msg), status: result?.status || 502 };
}

app.get("/api/seanime/status", async (_req, res) => {
  try {
    const result = await seanimeRequest("/api/v1/status", { timeout: 5000 });
    if (!result.ok || !result.json) {
      return res.json({ reachable: false, serverUrl: SEANIME_URL, error: seanimeError(result, "Seanime did not respond").error });
    }
    const d = result.json.data || {};
    res.json({
      reachable: true,
      serverUrl: SEANIME_URL,
      version: d.version || "",
      versionName: d.versionName || "",
      serverHasPassword: Boolean(d.serverHasPassword),
      passwordConfigured: Boolean(SEANIME_PASSWORD),
      os: d.os || "",
      clientDevice: d.clientDevice || "",
      serverReady: d.serverReady !== false,
      user: d.user?.viewer?.name || null,
    });
  } catch (err) {
    res.json({
      reachable: false,
      serverUrl: SEANIME_URL,
      error:
        err?.name === "AbortError"
          ? "Seanime server timed out"
          : `Could not reach Seanime at ${SEANIME_URL}. Is the server running?`,
    });
  }
});

app.get("/api/seanime/extensions", async (_req, res) => {
  try {
    const result = await seanimeRequest("/api/v1/extensions/all", { method: "POST", body: {} });
    if (!result.ok) return res.status(result.status || 502).json(seanimeError(result, "Could not list Seanime extensions"));
    const d = result.json?.data || {};
    const slim = (list) =>
      (list || []).map((e) => ({
        id: e.id,
        name: e.name,
        version: e.version,
        type: e.type,
        author: e.author,
        manifestURI: e.manifestURI,
        description: e.description,
      }));
    res.json({
      extensions: slim(d.extensions),
      disabled: slim(d.disabledExtensions),
      invalid: slim(d.invalidExtensions),
    });
  } catch (err) {
    res.status(502).json({ error: err?.name === "AbortError" ? "Seanime request timed out" : "Could not reach Seanime server" });
  }
});

app.post("/api/seanime/install", async (req, res) => {
  const manifestURI = typeof req.body?.manifestURI === "string" ? req.body.manifestURI.trim() : "";
  const id = typeof req.body?.id === "string" ? req.body.id.trim() : "";
  try {
    let target = manifestURI;
    if (!target && id) {
      // Install by extension id: look up its manifestURI in our catalog.
      const entry = [...BUILTIN_MANIFESTS, ...readUserManifests()];
      for (const url of entry) {
        try {
          const m = await fetchManifest(url);
          if (m.id === id) {
            target = url;
            break;
          }
        } catch {
          /* skip */
        }
      }
    }
    if (!target) return res.status(400).json({ error: "manifestURI or id is required" });
    const result = await seanimeRequest("/api/v1/extensions/external/install", {
      method: "POST",
      body: { manifestUri: target },
    });
    if (!result.ok) return res.status(result.status || 502).json(seanimeError(result, "Seanime could not install this extension"));
    res.json({ ok: true, data: result.json?.data ?? true });
  } catch (err) {
    res.status(502).json({ error: err?.name === "AbortError" ? "Seanime install timed out" : "Could not reach Seanime server" });
  }
});

app.post("/api/seanime/uninstall", async (req, res) => {
  const id = typeof req.body?.id === "string" ? req.body.id.trim() : "";
  if (!id) return res.status(400).json({ error: "id is required" });
  try {
    const result = await seanimeRequest("/api/v1/extensions/external/uninstall", {
      method: "POST",
      body: { id },
    });
    if (!result.ok) return res.status(result.status || 502).json(seanimeError(result, "Seanime could not uninstall this extension"));
    res.json({ ok: true, data: result.json?.data ?? true });
  } catch (err) {
    res.status(502).json({ error: err?.name === "AbortError" ? "Seanime uninstall timed out" : "Could not reach Seanime server" });
  }
});

app.get("/api/seanime/config/:id", async (req, res) => {
  try {
    const result = await seanimeRequest(`/api/v1/extensions/user-config/${encodeURIComponent(req.params.id)}`);
    if (!result.ok) return res.status(result.status || 502).json(seanimeError(result, "Could not read Seanime user config"));
    res.json({ ok: true, data: result.json?.data ?? null });
  } catch (err) {
    res.status(502).json({ error: err?.name === "AbortError" ? "Seanime request timed out" : "Could not reach Seanime server" });
  }
});

app.post("/api/seanime/config", async (req, res) => {
  const id = typeof req.body?.id === "string" ? req.body.id.trim() : "";
  const version = Number(req.body?.version);
  const values = req.body?.values && typeof req.body.values === "object" ? req.body.values : null;
  if (!id || !values || !Number.isFinite(version)) {
    return res.status(400).json({ error: "id, version and values are required" });
  }
  // Seanime stores every config value as a string.
  const stringValues = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, String(v)]));
  try {
    const result = await seanimeRequest("/api/v1/extensions/user-config", {
      method: "POST",
      body: { id, version, values: stringValues },
    });
    if (!result.ok) return res.status(result.status || 502).json(seanimeError(result, "Seanime rejected this configuration"));
    res.json({ ok: true, data: result.json?.data ?? true });
  } catch (err) {
    res.status(502).json({ error: err?.name === "AbortError" ? "Seanime config save timed out" : "Could not reach Seanime server" });
  }
});

/* ------------------------------------------------------------------ */
/*  Seanime catalogs (marketplace.json / repository.json)              */
/* ------------------------------------------------------------------ */

for (const file of ["marketplace.json", "repository.json"]) {
  const filePath = path.join(__dirname, file);
  app.get(`/${file}`, (_req, res) => {
    res.type("application/json").sendFile(filePath);
  });
}

/* ------------------------------------------------------------------ */
/*  Frontend                                                           */
/* ------------------------------------------------------------------ */

if (isProd) {
  const distDir = path.join(__dirname, "dist");
  app.use(express.static(distDir));
  app.get("*", (_req, res) => res.sendFile(path.join(distDir, "index.html")));
} else {
  const { createServer } = await import("vite");
  const vite = await createServer({
    root: __dirname,
    server: { middlewareMode: true },
    appType: "spa",
  });
  app.use(vite.middlewares);
}

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const iface of list || []) {
      if (iface.family === "IPv4" && !iface.internal) out.push(iface.address);
    }
  }
  return out;
}

app.listen(PORT, HOST, () => {
  console.log(`\n  Anime Market running at http://localhost:${PORT}`);
  if (HOST === "0.0.0.0") {
    for (const ip of lanAddresses()) console.log(`  On your phone / iOS (same Wi-Fi): http://${ip}:${PORT}`);
  }
  console.log(`  Seanime local server target: ${SEANIME_URL}${SEANIME_PASSWORD ? " (password auth)" : ""}`);
  console.log(`  For iOS Seanime Server (Mobile), paste this in its Marketplace URL:\n  https://raw.githubusercontent.com/Trancezzzz/anime-market/refs/heads/main/marketplace.json\n`);
});
