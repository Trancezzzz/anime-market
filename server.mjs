import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isProd = process.env.NODE_ENV === "production";
const PORT = Number(process.env.PORT || 5173);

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

app.listen(PORT, () => {
  console.log(`\n  Anime Market running at http://localhost:${PORT}\n`);
});
