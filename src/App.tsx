import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Extension, ExtensionConfig, TorBoxState } from "./types";
import { store } from "./lib/storage";
import {
  addExtension as apiAddExtension,
  getSeanimeInstalled,
  getSeanimeStatus,
  loadCatalog,
  removeExtension as apiRemoveExtension,
  seanimeInstall,
  seanimeSaveConfig,
  seanimeUninstall,
  verifyTorBoxKey,
  type SeanimeStatus,
} from "./lib/api";
import { ExtensionCard, prettyType } from "./components/ExtensionCard";
import { ExtensionDetail } from "./components/ExtensionDetail";
import { TorBoxModal } from "./components/TorBoxModal";
import { AddExtensionModal } from "./components/AddExtensionModal";

type Filter = "all" | "installed" | "available";

// Files served from the repo root (raw GitHub + GitHub Pages). These are what
// Seanime itself consumes: `marketplace.json` for Extensions -> Marketplace and
// `repository.json` for Add Extension -> Install from repository.
const SEANIME_MARKETPLACE_URL =
  "https://raw.githubusercontent.com/Trancezzzz/anime-market/refs/heads/main/marketplace.json";
const SEANIME_REPOSITORY_URL =
  "https://raw.githubusercontent.com/Trancezzzz/anime-market/refs/heads/main/repository.json";

interface Toast {
  id: number;
  text: string;
}

export default function App() {
  const [extensions, setExtensions] = useState<Extension[]>([]);
  const [loadErrors, setLoadErrors] = useState<Array<{ url: string; error: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [installed, setInstalled] = useState<Record<string, boolean>>(() => store.getInstalled());
  const [configs, setConfigs] = useState<Record<string, ExtensionConfig>>(() => store.getConfigs());
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [detailId, setDetailId] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [showTorBox, setShowTorBox] = useState(false);
  const [torbox, setTorbox] = useState<TorBoxState>({
    apiKey: store.getTorBoxKey(),
    status: "idle",
    account: null,
    error: null,
  });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [seanime, setSeanime] = useState<SeanimeStatus | null>(null);
  const [seanimeBusy, setSeanimeBusy] = useState<string | null>(null);
  const toastId = useRef(0);

  const toast = useCallback((text: string) => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, text }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2600);
  }, []);

  /* ----------------------------- catalog ----------------------------- */

  const loadExtensions = useCallback(async (force = false) => {
    setLoading(true);
    try {
      const data = await loadCatalog(force);
      setExtensions(data.extensions || []);
      setLoadErrors(data.errors || []);
    } catch {
      setLoadErrors([{ url: "/api/extensions", error: "Could not load extension catalog" }]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadExtensions();
  }, [loadExtensions]);

  /* -------------------------- local Seanime server -------------------------- */

  const syncSeanime = useCallback(async (announce = false) => {
    const status = await getSeanimeStatus();
    setSeanime(status);
    if (status.reachable) {
      const remote = await getSeanimeInstalled();
      if (remote) {
        const next: Record<string, boolean> = {};
        for (const e of remote.extensions) next[e.id] = true;
        setInstalled(next);
        store.setInstalled(next);
      }
      if (announce) toast(`Connected to Seanime ${status.version || ""}`.trim());
      return status;
    }
    if (announce) toast(status.error || "Seanime server not reachable");
    return status;
  }, [toast]);

  useEffect(() => {
    syncSeanime();
  }, [syncSeanime]);

  /* ----------------------------- install ----------------------------- */

  async function toggleInstall(id: string) {
    if (seanime?.reachable) {
      const wasInstalled = Boolean(installed[id]);
      setSeanimeBusy(id);
      const result = wasInstalled ? await seanimeUninstall(id) : await seanimeInstall(id);
      setSeanimeBusy(null);
      if (!result.ok) {
        toast(result.error || "Seanime request failed");
        return;
      }
      setInstalled((prev) => {
        const next = { ...prev, [id]: !wasInstalled };
        store.setInstalled(next);
        return next;
      });
      toast(wasInstalled ? "Uninstalled from Seanime" : "Installed in Seanime");
      return;
    }

    setInstalled((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      store.setInstalled(next);
      toast(next[id] ? "Marked as installed" : "Marked as not installed");
      return next;
    });
  }

  async function saveConfig(id: string, values: ExtensionConfig): Promise<{ ok: boolean; error?: string }> {
    setConfigs((prev) => {
      const next = { ...prev, [id]: values };
      store.setConfigs(next);
      return next;
    });

    if (seanime?.reachable) {
      const ext = extensions.find((e) => e.id === id);
      const version = Number(ext?.userConfig?.version ?? 1) || 1;
      const result = await seanimeSaveConfig(id, version, values);
      if (!result.ok) return { ok: false, error: result.error || "Saved in browser, but Seanime rejected the config" };
      return { ok: true };
    }
    return { ok: true };
  }

  async function addExtension(url: string) {
    const result = await apiAddExtension(url);
    if (!result.ok || !result.extension) {
      return { ok: false, error: result.error || "Failed to add extension" };
    }

    const ext: Extension = result.extension;
    setExtensions((prev) => {
      const exists = prev.some((e) => e.id === ext.id || e.manifestURI === ext.manifestURI);
      return exists ? prev.map((e) => (e.id === ext.id ? ext : e)) : [...prev, ext];
    });
    setLoadErrors((prev) => prev.filter((e) => e.url !== url));
    return { ok: true };
  }

  async function removeExtension(ext: Extension) {
    const result = await apiRemoveExtension(ext.manifestURI);
    if (!result.ok) {
      toast(result.error || "Could not remove extension");
      return;
    }
    setExtensions((prev) => prev.filter((e) => e.id !== ext.id));
    setDetailId(null);
    toast("Extension removed");
  }

  async function refreshCatalog() {
    await loadExtensions(true);
    toast("Catalog refreshed");
  }

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${label} copied`);
    } catch {
      toast("Clipboard unavailable");
    }
  }

  /* ----------------------------- torbox ------------------------------ */

  const verifyTorBox = useCallback(async (apiKey: string, silent = false) => {
    const key = apiKey.trim();
    setTorbox({ apiKey: key, status: "checking", account: null, error: null });
    const data = await verifyTorBoxKey(key);

    if (data.ok) {
      store.setTorBoxKey(key);
      setTorbox({ apiKey: key, status: "valid", account: data.account, error: null });
      if (!silent) toast("TorBox key verified");
      return true;
    }

    if (data.unverified) {
      store.setTorBoxKey(key);
      setTorbox({
        apiKey: key,
        status: "saved",
        account: null,
        error: data.error || "Saved locally — verification unavailable on static hosting",
      });
      if (!silent) toast("TorBox key saved locally");
      return true;
    }

    setTorbox({
      apiKey: key,
      status: "invalid",
      account: null,
      error: data.error || "TorBox rejected this key",
    });
    return false;
  }, [toast]);

  function disconnectTorBox() {
    store.setTorBoxKey("");
    setTorbox({ apiKey: "", status: "idle", account: null, error: null });
    toast("TorBox disconnected");
  }

  // Auto-verify a saved key once on load so the header status is accurate.
  useEffect(() => {
    if (torbox.apiKey && torbox.status === "idle") {
      verifyTorBox(torbox.apiKey, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ----------------------------- derived ----------------------------- */

  const types = useMemo(() => {
    const set = new Set(extensions.map((e) => e.type));
    return Array.from(set).sort();
  }, [extensions]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return extensions.filter((e) => {
      if (filter === "installed" && !installed[e.id]) return false;
      if (filter === "available" && installed[e.id]) return false;
      if (typeFilter !== "all" && e.type !== typeFilter) return false;
      if (!q) return true;
      return [e.name, e.author, e.description, e.id, e.type]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [extensions, query, filter, typeFilter, installed]);

  const installedCount = useMemo(
    () => extensions.filter((e) => installed[e.id]).length,
    [extensions, installed]
  );

  const detailExt = detailId ? extensions.find((e) => e.id === detailId) || null : null;

  const torboxPill =
    torbox.status === "valid"
      ? { cls: "ok", label: "TorBox connected" }
      : torbox.status === "saved"
      ? { cls: "checking", label: "TorBox key saved" }
      : torbox.status === "checking"
      ? { cls: "checking", label: "Checking TorBox…" }
      : torbox.status === "invalid"
      ? { cls: "bad", label: "TorBox key invalid" }
      : { cls: "off", label: "Connect TorBox" };

  const torboxActive = torbox.status === "valid" || torbox.status === "saved";

  return (
    <div className="app">
      <div className="bg-orb bg-orb-a" aria-hidden="true" />
      <div className="bg-orb bg-orb-b" aria-hidden="true" />

      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32" width="22" height="22" fill="none">
              <path d="M16 2.5 29 9.5v13L16 29.5 3 22.5v-13L16 2.5Z" stroke="currentColor" strokeWidth="2" />
              <path d="M10.5 19.5v-7l11 7v-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div className="brand-text">
            <span className="brand-name">Anime Market</span>
            <span className="brand-sub">Extensions for Seanime</span>
          </div>
        </div>

        <div className="topbar-actions">
          <button className="btn btn-ghost" onClick={refreshCatalog} disabled={loading}>
            ↻ Refresh
          </button>
          <button className="btn btn-ghost" onClick={() => setShowAdd(true)}>
            + Add extension
          </button>
          <button className={`torbox-pill pill-${torboxPill.cls}`} onClick={() => setShowTorBox(true)}>
            <span className="pill-dot" />
            {torboxPill.label}
          </button>
        </div>
      </header>

      <main className="main">
        <section className="hero">
          <div className="hero-copy">
            <span className="eyebrow">Torrent providers · community built</span>
            <h1>
              One shelf for your <span className="grad">Seanime extensions</span>.
            </h1>
            <p>
              Browse the catalog, tune each provider's settings, and link your TorBox account —
              all from one clean place. Manifests always load straight from their source.
            </p>
            <div className="hero-stats">
              <div className="stat">
                <strong>{extensions.length}</strong>
                <span>extensions listed</span>
              </div>
              <div className="stat">
                <strong>{installedCount}</strong>
                <span>installed</span>
              </div>
              <div className="stat">
                <strong className={torboxActive ? "stat-ok" : ""}>
                  {torbox.status === "valid" ? "Active" : torbox.status === "saved" ? "Saved" : "Off"}
                </strong>
                <span>TorBox account</span>
              </div>
            </div>
          </div>

          <button className="torbox-spot" onClick={() => setShowTorBox(true)}>
            <div className="spot-head">
              <div className="torbox-mark small" aria-hidden="true">
                <svg viewBox="0 0 32 32" width="22" height="22" fill="none">
                  <path d="M6 20.5c3.5-6 8.5-9 13-9 2.6 0 4.7.9 6 2.4-1.6 6.4-7.2 10.1-13.2 10.1-2.5 0-4.5-.9-5.8-3.5Z" fill="currentColor" opacity=".9" />
                  <path d="M19 11.5c.5-4 2.6-6.5 5.8-7.5-.4 3.4-2.2 6-5.8 7.5Z" fill="currentColor" opacity=".55" />
                </svg>
              </div>
              <span className={`status-pill ${torboxActive ? "status-ok" : "status-off"}`}>
                <span className="pulse" />
                {torbox.status === "valid"
                  ? "Connected"
                  : torbox.status === "saved"
                  ? "Saved locally"
                  : "Not connected"}
              </span>
            </div>
            <h3>TorBox API key</h3>
            <p>
              {torbox.status === "valid"
                ? "Your key is verified and saved in this browser."
                : torbox.status === "saved"
                ? "Your key is saved in this browser (unverified on static hosting)."
                : "Paste your API key to verify your plan and reuse it across extensions."}
            </p>
            <span className="spot-cta">
              {torboxActive ? "Manage account →" : "Enter API key →"}
            </span>
          </button>
        </section>

        <section className="catalog">
          <div className="catalog-head">
            <div>
              <h2>Marketplace</h2>
              <p className="muted">Server manifests, live from source. Nothing is bundled or modified.</p>
            </div>
            <div className="search-wrap">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
                <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2" />
                <path d="m20 20-3.2-3.2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
              <input
                type="search"
                placeholder="Search extensions, authors…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          </div>

          <div className="filters">
            <div className="segmented" role="tablist">
              {(["all", "available", "installed"] as Filter[]).map((f) => (
                <button
                  key={f}
                  role="tab"
                  aria-selected={filter === f}
                  className={filter === f ? "active" : ""}
                  onClick={() => setFilter(f)}
                >
                  {f === "all" ? "All" : f === "available" ? "Available" : "Installed"}
                  <span className="seg-count">
                    {f === "all"
                      ? extensions.length
                      : f === "installed"
                      ? installedCount
                      : extensions.length - installedCount}
                  </span>
                </button>
              ))}
            </div>

            {types.length > 1 && (
              <select
                className="type-select"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                aria-label="Filter by type"
              >
                <option value="all">All types</option>
                {types.map((t) => (
                  <option key={t} value={t}>
                    {prettyType(t)}
                  </option>
                ))}
              </select>
            )}
          </div>

          {loadErrors.length > 0 && (
            <div className="error-banner">
              {loadErrors.map((e) => (
                <div key={e.url}>
                  <strong>Could not load</strong> <code>{e.url}</code> — {e.error}
                </div>
              ))}
            </div>
          )}

          {loading && extensions.length === 0 ? (
            <div className="skeleton-grid">
              {[0, 1, 2].map((i) => (
                <div className="skeleton" key={i} />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="empty">
              <h3>Nothing here yet</h3>
              <p className="muted">
                {query || filter !== "all" || typeFilter !== "all"
                  ? "Try clearing your search or filters."
                  : "Add an extension by its manifest URL to get started."}
              </p>
              <button className="btn btn-primary" onClick={() => setShowAdd(true)}>
                + Add extension
              </button>
            </div>
          ) : (
            <div className="grid">
              {filtered.map((ext) => (
                <ExtensionCard
                  key={ext.id}
                  ext={ext}
                  installed={Boolean(installed[ext.id])}
                  onOpen={() => setDetailId(ext.id)}
                  onInstall={() => toggleInstall(ext.id)}
                />
              ))}
            </div>
          )}
        </section>

        <section className="connect">
          <div className="connect-head">
            <span className="eyebrow">Use in Seanime</span>
            <h2>Point Seanime at Anime Market</h2>
            <p className="muted">
              Seanime reads any JSON array of extension listings from a URL you give it. These
              two files live at this repo's root and list the same extensions shown above.
            </p>
          </div>

          <div className="connect-grid">
            <div className="connect-card">
              <span className="connect-kicker">Marketplace URL</span>
              <p>
                In Seanime: <strong>Extensions → Marketplace → source URL</strong> → paste → Save.
                Anime Market's listings then show up in Seanime's own marketplace tab.
              </p>
              <div className="connect-url">
                <code>{SEANIME_MARKETPLACE_URL}</code>
                <button
                  className="btn btn-primary"
                  onClick={() => copyText(SEANIME_MARKETPLACE_URL, "Marketplace URL")}
                >
                  Copy
                </button>
              </div>
            </div>

            <div className="connect-card">
              <span className="connect-kicker">Repository URL</span>
              <p>
                In Seanime: <strong>Extensions → Add → Install from repository</strong> → paste.
                Installs both torrent providers in one go.
              </p>
              <div className="connect-url">
                <code>{SEANIME_REPOSITORY_URL}</code>
                <button
                  className="btn btn-ghost"
                  onClick={() => copyText(SEANIME_REPOSITORY_URL, "Repository URL")}
                >
                  Copy
                </button>
              </div>
            </div>

            <div className="connect-card connect-server">
              <div className="connect-server-head">
                <span className="connect-kicker">Local Seanime server</span>
                <span
                  className={`status-pill ${
                    seanime?.reachable ? "status-ok" : seanime?.available ? "status-off" : "status-off"
                  }`}
                >
                  <span className="pulse" />
                  {seanime?.reachable
                    ? `Connected${seanime.version ? ` · v${seanime.version}` : ""}`
                    : seanime === null
                    ? "Checking…"
                    : seanime.available
                    ? "Not detected"
                    : "Static build"}
                </span>
              </div>
              {seanime?.reachable ? (
                <p>
                  Connected to <code>{seanime.serverUrl}</code>
                  {seanime.user ? ` as ${seanime.user}` : ""}. Install buttons and config saves go
                  straight into Seanime through the local backend proxy — no copy-paste needed.
                </p>
              ) : seanime?.available ? (
                <p>
                  The local backend is running, but no Seanime server answered at{" "}
                  <code>{seanime.serverUrl}</code>. Start Seanime (desktop or iOS Server app), then
                  reconnect. Use <code>SEANIME_URL</code> and <code>SEANIME_PASSWORD</code> env vars
                  if it runs elsewhere or is password-protected.
                </p>
              ) : (
                <p>
                  This Pages build is static, so direct installs into Seanime need the Node backend.
                  Run <code>npm run dev</code> on your PC (or the machine running Seanime) and open
                  the app from there — it auto-detects Seanime at <code>127.0.0.1:43211</code>.
                </p>
              )}
              <div className="connect-url">
                <code>{seanime?.serverUrl || "http://127.0.0.1:43211"}</code>
                <button
                  className="btn btn-ghost"
                  onClick={() => syncSeanime(true)}
                  disabled={!seanime?.available}
                >
                  {seanime?.reachable ? "Refresh" : "Reconnect"}
                </button>
              </div>
            </div>

            <div className="connect-card connect-ios">
              <span className="connect-kicker">iOS · Seanime Server (Mobile) & Tenji</span>
              <p>
                <strong>Server app on iPhone/iPad:</strong> start the server, open the local web UI
                at <code>127.0.0.1:43211</code> (or open Client), then go to Extensions → Marketplace
                → change repository URL and paste the Marketplace URL above. It fetches this catalog
                directly, so nothing else is needed.
              </p>
              <p>
                <strong>PC server + Tenji on iPhone:</strong> run <code>npm run dev</code> on the PC
                (it listens on all interfaces) and open the LAN URL it prints — e.g.{" "}
                <code>http://192.168.x.x:5173</code> — in iPhone Safari. From there, installs and
                config saves land on the PC's Seanime server. For TorBox, keep the key in Seanime's
                own Debrid settings or verify it here.
              </p>
            </div>
          </div>
        </section>

        <section className="how">
          <h2>How installing works</h2>
          <ol className="steps">
            <li>
              <span className="step-n">01</span>
              <h4>Copy a catalog URL</h4>
              <p>
                Use the Marketplace URL to browse these listings inside Seanime, or the
                Repository URL to install both providers at once.
              </p>
            </li>
            <li>
              <span className="step-n">02</span>
              <h4>Seanime installs it</h4>
              <p>
                Seanime fetches the manifest and its <code>payloadURI</code> script itself, saves
                it under its extension folder, and asks for config values when required.
              </p>
            </li>
            <li>
              <span className="step-n">03</span>
              <h4>Tune values here first</h4>
              <p>
                Open a listing to see its real fields and defaults, copy the values into
                Seanime's config panel, and keep the JSON as a backup.
              </p>
            </li>
          </ol>
        </section>

        <footer className="footer">
          <span>Anime Market · unofficial helper for Seanime extension manifests</span>
          <span className="mono">manifests load live from their source</span>
        </footer>
      </main>

      {detailExt && (
        <ExtensionDetail
          ext={detailExt}
          installed={Boolean(installed[detailExt.id])}
          config={configs[detailExt.id] || {}}
          serverConnected={Boolean(seanime?.reachable)}
          busy={seanimeBusy === detailExt.id}
          onClose={() => setDetailId(null)}
          onToggleInstall={() => toggleInstall(detailExt.id)}
          onSaveConfig={(values) => saveConfig(detailExt.id, values)}
          onRemove={() => removeExtension(detailExt)}
          onToast={toast}
        />
      )}

      {showTorBox && (
        <TorBoxModal
          state={torbox}
          onClose={() => setShowTorBox(false)}
          onVerify={verifyTorBox}
          onDisconnect={disconnectTorBox}
        />
      )}

      {showAdd && (
        <AddExtensionModal
          onClose={() => setShowAdd(false)}
          onAdd={addExtension}
          onToast={toast}
        />
      )}

      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div className="toast" key={t.id}>
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}
