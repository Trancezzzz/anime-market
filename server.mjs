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

// The mirrored catalog lives in marketplace.json at the repo root; every entry
// points at a manifest under /extensions. Reading it here keeps the app, the
// server and the published Seanime listing in sync — add/remove an extension by
// editing marketplace.json (plus its mirrored folder).
function readCatalogManifests() {
  try {
    const raw = fs.readFileSync(path.join(__dirname, "marketplace.json"), "utf8");
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((e) => (typeof e?.manifestURI === "string" ? e.manifestURI.trim() : ""))
      .filter(Boolean);
  } catch {
    return [];
  }
}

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
  const catalog = readCatalogManifests();
  const builtin = catalog.map((url) => ({ url, builtin: true }));
  const user = readUserManifests()
    .filter((url) => !catalog.includes(url))
    .map((url) => ({ url, builtin: false }));

  const results = await Promise.allSettled(
    [...builtin, ...user].map(async (entry) => {
      const manifest = await fetchManifest(entry.url);
      return { ...manifest, builtin: entry.builtin };
    })
  );

  const extensions = [];
  const errors = [];
  const seenIds = new Set();
  results.forEach((r, i) => {
    const entry = [...builtin, ...user][i];
    if (r.status === "fulfilled") {
      // Built-ins win over a user-added copy of the same extension ID.
      if (seenIds.has(r.value.id)) return;
      seenIds.add(r.value.id);
      extensions.push(r.value);
    } else {
      errors.push({ url: entry.url, error: r.reason?.message || String(r.reason) });
    }
  });

  res.json({ extensions, errors });
});

app.post("/api/extensions", async (req, res) => {
  const url = typeof req.body?.manifestURI === "string" ? req.body.manifestURI.trim() : "";
  if (!url) return res.status(400).json({ error: "manifestURI is required" });

  try {
    const manifest = await fetchManifest(url);
    const isBuiltin = readCatalogManifests().includes(url);
    if (!isBuiltin) {
      const list = readUserManifests();
      if (!list.includes(url)) {
        list.push(url);
        writeUserManifests(list);
      }
    }
    res.json({ extension: { ...manifest, builtin: isBuiltin } });
  } catch (err) {
    res.status(400).json({ error: err?.message || "Could not load manifest" });
  }
});

app.delete("/api/extensions", (req, res) => {
  const url = typeof req.body?.manifestURI === "string" ? req.body.manifestURI.trim() : "";
  if (!url) return res.status(400).json({ error: "manifestURI is required" });
  if (readCatalogManifests().includes(url)) {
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
/*  Debrid key verification (TorBox, Real-Debrid, AllDebrid, Premiumize) */
/* ------------------------------------------------------------------ */

const DEBRID_PROVIDERS = ["torbox", "realdebrid", "alldebrid", "premiumize"];

function parseJsonLoose(text) {
  try {
    return JSON.parse(text);
  } catch {
    return { raw: String(text || "").slice(0, 500) };
  }
}

async function verifyDebridKey(provider, apiKey) {
  const id = String(provider || "").toLowerCase();
  if (!DEBRID_PROVIDERS.includes(id)) {
    return { ok: false, status: 400, error: "Choose a valid debrid provider" };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    if (id === "torbox") {
      const upstream = await fetch("https://api.torbox.app/v1/api/user/me", {
        signal: controller.signal,
        headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
      });
      const payload = parseJsonLoose(await upstream.text());
      if (!upstream.ok || payload?.success === false) {
        return {
          ok: false,
          status: upstream.status === 401 ? 401 : 400,
          error: String(payload?.detail || payload?.error || `TorBox rejected the key (HTTP ${upstream.status})`),
        };
      }
      return { ok: true, account: payload?.data ?? payload };
    }

    if (id === "realdebrid") {
      const upstream = await fetch("https://api.real-debrid.com/rest/1.0/user", {
        signal: controller.signal,
        headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
      });
      const payload = parseJsonLoose(await upstream.text());
      if (!upstream.ok || payload?.error) {
        return {
          ok: false,
          status: upstream.status === 401 ? 401 : 400,
          error: String(payload?.error || `Real-Debrid rejected the key (HTTP ${upstream.status})`),
        };
      }
      return {
        ok: true,
        account: {
          username: payload?.username,
          email: payload?.email,
          plan: payload?.type,
          premium: Number(payload?.premium) > 0,
          premium_expires_at: payload?.expiration,
          points: payload?.points,
        },
      };
    }

    if (id === "alldebrid") {
      const upstream = await fetch("https://api.alldebrid.com/v4.1/user?agent=AnimeMarket", {
        signal: controller.signal,
        headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
      });
      const payload = parseJsonLoose(await upstream.text());
      if (!upstream.ok || payload?.status !== "success") {
        const detail =
          payload?.error?.message ||
          payload?.error?.code ||
          payload?.error ||
          `AllDebrid rejected the key (HTTP ${upstream.status})`;
        return { ok: false, status: upstream.status === 401 ? 401 : 400, error: String(detail) };
      }
      const user = payload?.data?.user ?? payload?.data ?? {};
      return {
        ok: true,
        account: {
          username: user.username,
          email: user.email,
          plan: user.isPremium ? "Premium" : "Free",
          is_premium: Boolean(user.isPremium),
          premium_expires_at: user.premiumUntil,
        },
      };
    }

    // premiumize
    const upstream = await fetch("https://www.premiumize.me/api/account/info", {
      signal: controller.signal,
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
    });
    const payload = parseJsonLoose(await upstream.text());
    if (!upstream.ok || payload?.status !== "success") {
      return {
        ok: false,
        status: upstream.status === 401 ? 401 : 400,
        error: String(payload?.message || `Premiumize rejected the key (HTTP ${upstream.status})`),
      };
    }
    const premiumUntil = Number(payload?.premium_until) || 0;
    return {
      ok: true,
      account: {
        customer_id: payload?.customer_id,
        plan: premiumUntil * 1000 > Date.now() ? "Premium" : "Free",
        premium_until: premiumUntil || null,
        limit_used: payload?.limit_used,
        space_used: payload?.space_used,
      },
    };
  } catch (err) {
    const aborted = err?.name === "AbortError";
    return {
      ok: false,
      status: 502,
      error: aborted ? "Debrid provider request timed out" : "Could not reach the debrid provider API",
    };
  } finally {
    clearTimeout(timer);
  }
}

app.post("/api/debrid/verify", async (req, res) => {
  const provider = typeof req.body?.provider === "string" ? req.body.provider.trim().toLowerCase() : "";
  const apiKey = typeof req.body?.apiKey === "string" ? req.body.apiKey.trim() : "";
  if (!provider) return res.status(400).json({ ok: false, error: "provider is required" });
  if (!apiKey) return res.status(400).json({ ok: false, error: "API key is required" });

  const result = await verifyDebridKey(provider, apiKey);
  if (!result.ok) {
    return res.status(result.status || 400).json({ ok: false, error: result.error });
  }
  res.json({ ok: true, provider, account: result.account });
});

// Backwards-compatible TorBox route.
app.post("/api/torbox/verify", async (req, res) => {
  const apiKey = typeof req.body?.apiKey === "string" ? req.body.apiKey.trim() : "";
  if (!apiKey) return res.status(400).json({ ok: false, error: "API key is required" });
  const result = await verifyDebridKey("torbox", apiKey);
  if (!result.ok) {
    return res.status(result.status || 400).json({ ok: false, error: result.error });
  }
  res.json({ ok: true, account: result.account });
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

async function seanimeRequest(pathname, { method = "GET", body, timeout = 25000, clientId } = {}) {
  const origin = seanimeOrigin();
  const headers = {
    Accept: "application/json",
    // Seanime only allows privileged extension management from a trusted
    // local origin or with a server password. Server-side we can present both.
    Origin: origin,
    Referer: `${origin}/`,
  };
  if (SEANIME_TOKEN) headers["X-Seanime-Token"] = SEANIME_TOKEN;
  if (clientId) headers["X-Seanime-Client-Id"] = clientId;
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
      (list || []).map((item) => {
        const e = item?.extension || item || {};
        return {
          id: e.id || item?.id,
          code: item?.code,
          reason: item?.reason,
          name: e.name,
          version: e.version,
          type: e.type,
          author: e.author,
          manifestURI: e.manifestURI,
          description: e.description,
        };
      });
    res.json({
      extensions: slim(d.extensions),
      disabled: slim(d.disabledExtensions),
      invalid: slim(d.invalidExtensions),
    });
  } catch (err) {
    res.status(502).json({ error: err?.name === "AbortError" ? "Seanime request timed out" : "Could not reach Seanime server" });
  }
});

// Plugins with permission scopes (anilist, storage, ...) stay unloaded in
// Seanime until the user grants them from the extension page. That grant is a
// WebSocket challenge: request it for a client ID, receive a one-time code on
// that client's /events socket, then submit the code. We run that handshake
// server-side so installing a plugin from Anime Market loads it right away.
async function grantSeanimePluginPermissions(pluginId) {
  const origin = seanimeOrigin();
  const clientId = `anime-market-${crypto.randomBytes(8).toString("hex")}`;
  const wsUrl = new URL("/events", origin.replace(/^http/, "ws"));
  wsUrl.searchParams.set("id", clientId);
  wsUrl.searchParams.set("platform", "web");
  if (SEANIME_TOKEN) wsUrl.searchParams.set("token", SEANIME_TOKEN);

  const ws = new WebSocket(wsUrl);
  let resolveCode;
  const codePromise = new Promise((resolve) => (resolveCode = resolve));
  ws.addEventListener("message", (ev) => {
    try {
      const msg = JSON.parse(String(ev.data));
      if (
        msg?.type === "grant-plugin-permission-check" &&
        typeof msg.payload === "string" &&
        msg.payload.startsWith(`${pluginId}$$$`)
      ) {
        resolveCode(msg.payload);
      }
    } catch {
      /* ignore non-JSON frames */
    }
  });

  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Seanime websocket timed out")), 5000);
      ws.addEventListener(
        "open",
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true }
      );
      ws.addEventListener(
        "error",
        () => {
          clearTimeout(timer);
          reject(new Error("Could not connect to Seanime events socket"));
        },
        { once: true }
      );
    });

    const first = await seanimeRequest("/api/v1/extensions/plugin-permissions/grant", {
      method: "POST",
      body: { id: pluginId, clientId: "" },
      clientId,
      timeout: 10000,
    });
    if (!first.ok) return { ok: false, status: first.status, error: seanimeError(first, "Could not request plugin permissions").error };

    const code = await Promise.race([
      codePromise,
      new Promise((resolve) => setTimeout(() => resolve(null), 5000)),
    ]);
    if (!code) return { ok: false, status: 502, error: "Seanime did not send a permission challenge" };

    const token = String(code).split("$$$")[1];
    const second = await seanimeRequest("/api/v1/extensions/plugin-permissions/grant", {
      method: "POST",
      body: { id: pluginId, clientId: `CODE:${token}` },
      clientId,
      timeout: 10000,
    });
    if (!second.ok) return { ok: false, status: second.status, error: seanimeError(second, "Seanime could not grant permissions").error };
    return { ok: true };
  } catch (err) {
    return { ok: false, status: 502, error: err?.message || "Could not grant plugin permissions" };
  } finally {
    try {
      ws.close();
    } catch {
      /* ignore */
    }
  }
}

app.post("/api/seanime/grant-permissions", async (req, res) => {
  const id = typeof req.body?.id === "string" ? req.body.id.trim() : "";
  if (!id) return res.status(400).json({ error: "id is required" });
  const granted = await grantSeanimePluginPermissions(id);
  if (!granted.ok) return res.status(granted.status || 502).json({ error: granted.error || "Could not grant plugin permissions" });
  res.json({ ok: true });
});

app.post("/api/seanime/install", async (req, res) => {
  const manifestURI = typeof req.body?.manifestURI === "string" ? req.body.manifestURI.trim() : "";
  const id = typeof req.body?.id === "string" ? req.body.id.trim() : "";
  try {
    let target = manifestURI;
    let manifest = null;
    if (!target && id) {
      // Install by extension id: look up its manifestURI in our catalog.
      const entry = [...readCatalogManifests(), ...readUserManifests()];
      for (const url of entry) {
        try {
          const m = await fetchManifest(url);
          if (m.id === id) {
            target = url;
            manifest = m;
            break;
          }
        } catch {
          /* skip */
        }
      }
    }
    if (!target) return res.status(400).json({ error: "manifestURI or id is required" });
    if (!manifest) {
      try {
        manifest = await fetchManifest(target);
      } catch {
        /* install may still succeed; permissions grant checked by type below */
      }
    }
    const result = await seanimeRequest("/api/v1/extensions/external/install", {
      method: "POST",
      body: { manifestUri: target },
    });
    if (!result.ok) return res.status(result.status || 502).json(seanimeError(result, "Seanime could not install this extension"));

    let granted = false;
    let grantError = "";
    if (manifest?.type === "plugin") {
      const grant = await grantSeanimePluginPermissions(manifest.id);
      granted = grant.ok;
      if (!grant.ok) grantError = grant.error || "Could not grant plugin permissions";
    }
    res.json({ ok: true, data: result.json?.data ?? true, granted, grantError });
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
/*  Seanime Debrid settings proxy                                      */
/* ------------------------------------------------------------------ */

function maskSecret(value) {
  const s = String(value || "");
  if (!s) return "";
  return s.length > 8 ? `${s.slice(0, 4)}••••••••${s.slice(-4)}` : "••••••••";
}

function publicDebridSettings(raw) {
  const providerRaw = String(raw?.provider || "").toLowerCase();
  const provider = DEBRID_PROVIDERS.includes(providerRaw) ? providerRaw : "";
  const key = String(raw?.apiKey || "");
  return {
    exists: true,
    enabled: Boolean(raw?.enabled),
    provider,
    hasApiKey: Boolean(key),
    maskedKey: maskSecret(key),
    includeDebridStreamInLibrary: Boolean(raw?.includeDebridStreamInLibrary),
    streamAutoSelect: Boolean(raw?.streamAutoSelect),
    streamPreferredResolution: String(raw?.streamPreferredResolution || ""),
  };
}

async function fetchSeanimeDebridRaw() {
  const result = await seanimeRequest("/api/v1/debrid/settings");
  if (result.ok && result.json?.data) return { ok: true, raw: result.json.data };
  const errMsg = String(result.json?.error || result.json?.message || "");
  if (result.status === 404 || /not found/i.test(errMsg)) return { ok: true, raw: null };
  return { ok: false, status: result.status || 502, error: errMsg || "Could not read Seanime debrid settings" };
}

app.get("/api/seanime/debrid", async (_req, res) => {
  try {
    const found = await fetchSeanimeDebridRaw();
    if (!found.ok) return res.status(found.status).json({ error: found.error });
    if (!found.raw) {
      return res.json({
        ok: true,
        exists: false,
        settings: {
          exists: false,
          enabled: false,
          provider: "",
          hasApiKey: false,
          maskedKey: "",
          includeDebridStreamInLibrary: false,
          streamAutoSelect: false,
          streamPreferredResolution: "",
        },
      });
    }
    res.json({ ok: true, exists: true, settings: publicDebridSettings(found.raw) });
  } catch (err) {
    res.status(502).json({
      error: err?.name === "AbortError" ? "Seanime request timed out" : "Could not reach Seanime server",
    });
  }
});

app.post("/api/seanime/debrid", async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const provider = typeof body.provider === "string" ? body.provider.trim().toLowerCase() : "";
  if (provider && !DEBRID_PROVIDERS.includes(provider)) {
    return res.status(400).json({ error: "Choose a valid debrid provider" });
  }

  try {
    const found = await fetchSeanimeDebridRaw();
    if (!found.ok) return res.status(found.status).json({ error: found.error });
    const current = found.raw || {};

    const requestedProvider =
      body.provider !== undefined ? provider : String(current.provider || "").toLowerCase();
    if (requestedProvider && !DEBRID_PROVIDERS.includes(requestedProvider) && requestedProvider !== "dummy") {
      return res.status(400).json({ error: "Choose a valid debrid provider" });
    }

    const newKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
    const clearKey = Boolean(body.clearKey);
    let key = String(current.apiKey || "");
    if (clearKey) key = "";
    else if (newKey) key = newKey;

    const enabled = body.enabled !== undefined ? Boolean(body.enabled) : Boolean(current.enabled);
    if (enabled && !requestedProvider) {
      return res.status(400).json({ error: "Choose a debrid provider before enabling debrid" });
    }
    if (enabled && !key) {
      return res.status(400).json({ error: "An API key is required for this debrid provider" });
    }

    const settings = {
      ...current,
      id: current.id || 1,
      enabled,
      provider: requestedProvider,
      apiKey: key,
      includeDebridStreamInLibrary:
        body.includeDebridStreamInLibrary !== undefined
          ? Boolean(body.includeDebridStreamInLibrary)
          : Boolean(current.includeDebridStreamInLibrary),
      streamAutoSelect:
        body.streamAutoSelect !== undefined
          ? Boolean(body.streamAutoSelect)
          : Boolean(current.streamAutoSelect),
      streamPreferredResolution:
        body.streamPreferredResolution !== undefined
          ? String(body.streamPreferredResolution || "")
          : String(current.streamPreferredResolution || ""),
    };
    if (!settings.createdAt) settings.createdAt = new Date().toISOString();

    const result = await seanimeRequest("/api/v1/debrid/settings", {
      method: "PATCH",
      body: { settings },
    });
    if (!result.ok) {
      return res
        .status(result.status || 502)
        .json(seanimeError(result, "Seanime rejected the debrid settings"));
    }
    const saved = result.json?.data || settings;
    res.json({ ok: true, exists: true, settings: publicDebridSettings(saved) });
  } catch (err) {
    res.status(502).json({
      error: err?.name === "AbortError" ? "Seanime debrid save timed out" : "Could not reach Seanime server",
    });
  }
});

// Verify the key already stored inside Seanime without exposing it to the browser.
app.post("/api/seanime/debrid/verify-saved", async (_req, res) => {
  try {
    const found = await fetchSeanimeDebridRaw();
    if (!found.ok) return res.status(found.status).json({ error: found.error });
    const raw = found.raw;
    if (!raw || !raw.provider || !raw.apiKey) {
      return res.status(400).json({ error: "No debrid provider and key are configured in Seanime" });
    }
    const result = await verifyDebridKey(raw.provider, raw.apiKey);
    if (!result.ok) {
      return res.status(result.status || 400).json({ error: result.error });
    }
    res.json({ ok: true, provider: raw.provider, account: result.account });
  } catch (err) {
    res.status(502).json({
      error: err?.name === "AbortError" ? "Seanime request timed out" : "Could not reach Seanime server",
    });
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
