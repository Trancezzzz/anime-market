import { useEffect, useRef, useState } from "react";
import type { DebridAccount, DebridFormValues, DebridProviderId, DebridState } from "../types";
import { DEBRID_PROVIDERS, getDebridProvider } from "../lib/debrid";

interface Props {
  state: DebridState;
  onClose: () => void;
  onSave: (values: DebridFormValues) => Promise<boolean>;
  onDisconnect: () => void | Promise<void>;
}

const LABELS: Record<string, string> = {
  username: "Username",
  email: "Email",
  plan: "Plan",
  premium: "Premium",
  premium_expires_at: "Premium expires",
  premium_until: "Premium expires",
  premium_expiry: "Premium expires",
  premium_expires_at_unix: "Premium expires",
  is_premium: "Premium",
  type: "Account type",
  points: "Points",
  customer_id: "Customer ID",
  user_id: "User ID",
  id: "User ID",
  created_at: "Account created",
  updated_at: "Last updated",
  subscription_status: "Subscription",
  limit_used: "Quota used",
  space_used: "Storage used",
  referral_code: "Referral code",
};

function formatValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  const lower = key.toLowerCase();
  if (lower.includes("expire") || lower.includes("_at") || lower.includes("_until")) {
    const raw = typeof value === "number" ? (value > 10_000_000_000 ? value : value * 1000) : String(value);
    const d = new Date(raw);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
    }
  }
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function maskKey(key: string) {
  return key.length > 8 ? `${key.slice(0, 4)}••••••••${key.slice(-4)}` : "••••••••";
}

export function DebridModal({ state, onClose, onSave, onDisconnect }: Props) {
  const initialProvider: DebridProviderId =
    (state.provider as DebridProviderId) || "torbox";
  const [provider, setProvider] = useState<DebridProviderId>(initialProvider);
  const [key, setKey] = useState(state.apiKey || "");
  const [show, setShow] = useState(false);
  const [enabled, setEnabled] = useState(state.enabled || !state.hasKey);
  const [includeInLibrary, setIncludeInLibrary] = useState(state.includeDebridStreamInLibrary);
  const [autoSelect, setAutoSelect] = useState(state.streamAutoSelect);
  const [resolution, setResolution] = useState(state.streamPreferredResolution || "");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    setKey(state.apiKey || "");
    setEnabled(state.enabled || !state.hasKey);
    setIncludeInLibrary(state.includeDebridStreamInLibrary);
    setAutoSelect(state.streamAutoSelect);
    setResolution(state.streamPreferredResolution || "");
    if (state.provider) setProvider(state.provider as DebridProviderId);
  }, [
    state.apiKey,
    state.enabled,
    state.hasKey,
    state.provider,
    state.includeDebridStreamInLibrary,
    state.streamAutoSelect,
    state.streamPreferredResolution,
  ]);

  function chooseProvider(next: DebridProviderId) {
    if (next === provider) return;
    setProvider(next);
    // Never submit a key belonging to another provider.
    setKey("");
    if (!state.enabled && state.hasKey) setEnabled(true);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const typed = key.trim();
    const sameProvider = provider === state.provider;
    const hasUsableKey = Boolean(typed) || (sameProvider && state.hasKey);
    if (enabled && !hasUsableKey) return;
    await onSave({
      provider,
      apiKey: typed,
      enabled,
      includeDebridStreamInLibrary: includeInLibrary,
      streamAutoSelect: autoSelect,
      streamPreferredResolution: resolution,
    });
  }

  const info = getDebridProvider(provider);
  const account = (state.account || null) as DebridAccount | null;
  const entries = account
    ? Object.entries(account).filter(([, v]) => v !== null && typeof v !== "object")
    : [];
  const ordered = [
    ...entries.filter(([k]) => k in LABELS),
    ...entries.filter(([k]) => !(k in LABELS)),
  ];
  const shownMasked = state.maskedKey || (state.apiKey ? maskKey(state.apiKey) : "");
  const busy = state.status === "checking" || state.status === "saving";
  const typed = key.trim();
  const needsKey = enabled && !typed && !(provider === state.provider && state.hasKey);
  const saveLabel = busy
    ? state.status === "saving"
      ? "Saving…"
      : "Verifying…"
    : typed || provider !== state.provider || !state.hasKey
    ? "Verify & save"
    : "Save settings";

  const statusPill = (() => {
    if (state.status === "checking") return { cls: "status-checking", label: "Checking…" };
    if (state.status === "saving") return { cls: "status-checking", label: "Saving…" };
    if (state.status === "invalid") return { cls: "status-bad", label: "Key rejected" };
    if (state.status === "valid") return { cls: "status-ok", label: "Connected" };
    if (state.status === "saved") {
      return {
        cls: "status-saved",
        label: state.syncedToSeanime ? "Saved in Seanime" : "Saved locally",
      };
    }
    return { cls: "status-off", label: "Not connected" };
  })();

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal modal-torbox" role="dialog" aria-modal="true">
        <button className="modal-x" onClick={onClose} aria-label="Close">
          ✕
        </button>

        <header className="torbox-head">
          <div className="torbox-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32" width="30" height="30" fill="none">
              <path
                d="M16 4.2 24.5 18h-5.2l2 9.8L9.5 14h5.2L16 4.2Z"
                fill="currentColor"
                opacity=".92"
              />
            </svg>
          </div>
          <div>
            <h2>Debrid Service</h2>
            <p className="detail-sub">
              Connect TorBox, Real-Debrid, AllDebrid or Premiumize. When a local Seanime server is
              connected, this is pushed into Seanime's Debrid settings so torrent providers like Nyaa
              and AnimeTosho stream through your account.
            </p>
          </div>
        </header>

        <form className="torbox-form" onSubmit={submit}>
          <div className="debrid-field">
            <span className="field-label">Provider</span>
            <div className="debrid-provider-grid" role="radiogroup" aria-label="Debrid provider">
              {DEBRID_PROVIDERS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={provider === p.id}
                  className={`debrid-provider-btn ${provider === p.id ? "active" : ""}`}
                  onClick={() => chooseProvider(p.id)}
                >
                  <strong>{p.name}</strong>
                  <span>{p.tag}</span>
                </button>
              ))}
            </div>
          </div>

          <label className="field">
            <span className="field-label">{info?.name || "Provider"} API key</span>
            <div className="key-input">
              <input
                ref={inputRef}
                type={show ? "text" : "password"}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder={
                  provider === state.provider && state.hasKey
                    ? "Leave blank to keep the saved key"
                    : info?.placeholder || "Paste your API key…"
                }
                autoComplete="off"
                spellCheck={false}
              />
              <button
                type="button"
                className="key-toggle"
                onClick={() => setShow((s) => !s)}
                aria-label={show ? "Hide key" : "Show key"}
              >
                {show ? "Hide" : "Show"}
              </button>
            </div>
            {info && (
              <span className="debrid-key-hint">
                Get your key from{" "}
                <a href={info.keyUrl} target="_blank" rel="noreferrer">
                  {info.keyLinkLabel}
                </a>
              </span>
            )}
          </label>

          <div className="debrid-options">
            <label className="field field-switch">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              <span className="switch-ui" aria-hidden="true" />
              <span className="field-label">Enable debrid</span>
            </label>
            <label className="field field-switch">
              <input
                type="checkbox"
                checked={autoSelect}
                onChange={(e) => setAutoSelect(e.target.checked)}
              />
              <span className="switch-ui" aria-hidden="true" />
              <span className="field-label">Auto-select best torrent</span>
            </label>
            <label className="field field-switch">
              <input
                type="checkbox"
                checked={includeInLibrary}
                onChange={(e) => setIncludeInLibrary(e.target.checked)}
              />
              <span className="switch-ui" aria-hidden="true" />
              <span className="field-label">Include debrid streams in library</span>
            </label>
            <label className="field">
              <span className="field-label">Preferred resolution (auto-select)</span>
              <select value={resolution} onChange={(e) => setResolution(e.target.value)}>
                <option value="">Any</option>
                <option value="480">480p</option>
                <option value="720">720p</option>
                <option value="1080">1080p</option>
              </select>
            </label>
          </div>

          <div className="torbox-form-actions">
            <button type="submit" className="btn btn-primary" disabled={busy || needsKey}>
              {saveLabel}
            </button>
            {state.hasKey && (
              <button
                type="button"
                className="btn btn-danger-ghost"
                onClick={() => onDisconnect()}
                disabled={busy}
              >
                Disconnect
              </button>
            )}
          </div>
          {needsKey && (
            <p className="debrid-key-hint debrid-key-warn">
              Enter a {info?.name || "provider"} API key to {enabled ? "enable and save" : "save"}.
            </p>
          )}
          {!enabled && state.hasKey && provider === state.provider && (
            <p className="debrid-key-hint">
              Debrid is disabled — check "Enable debrid" to turn streaming on.
            </p>
          )}
        </form>

        <div className="torbox-status">
          {state.status === "idle" && !state.hasKey && (
            <p className="torbox-hint">
              Pick a provider, paste its API key, then save. The key is verified server-side (no
              browser CORS issues) and pushed to Seanime when connected. On the static Pages build
              the key is only stored in this browser; configure the same provider under Seanime →
              Settings → Debrid Service.
            </p>
          )}

          {state.status === "checking" && (
            <div className="torbox-note note-checking">
              <span className="spinner" aria-hidden="true" /> Checking key with{" "}
              {info?.name || "provider"}…
            </div>
          )}

          {state.status === "saving" && (
            <div className="torbox-note note-checking">
              <span className="spinner" aria-hidden="true" /> Saving into Seanime…
            </div>
          )}

          {state.status === "invalid" && (
            <div className="torbox-note note-error">
              <strong>Key rejected.</strong>{" "}
              {state.error || `${info?.name || "The provider"} did not accept this key.`}
            </div>
          )}

          {state.status === "saved" && (
            <div className="torbox-account torbox-account-saved">
              <div className="account-top">
                <span className={`status-pill ${statusPill.cls}`}>
                  <span className="pulse" /> {statusPill.label}
                </span>
                {shownMasked && <span className="muted mono">{shownMasked}</span>}
              </div>
              <p className="torbox-saved-note">
                {state.error ||
                  (state.syncedToSeanime
                    ? "Saved and active in Seanime. Providers like Nyaa and AnimeTosho will use it for streaming."
                    : "Saved in this browser. Paste the same provider and key in Seanime → Settings → Debrid Service to stream through it.")}
              </p>
            </div>
          )}

          {state.status === "valid" && (
            <div className="torbox-account">
              <div className="account-top">
                <span className={`status-pill ${statusPill.cls}`}>
                  <span className="pulse" /> {statusPill.label}
                </span>
                {state.syncedToSeanime && state.provider && (
                  <span className="status-pill status-ok">
                    <span className="pulse" /> In Seanime
                  </span>
                )}
                {shownMasked && <span className="muted mono">{shownMasked}</span>}
              </div>
              {account && ordered.length > 0 ? (
                <dl className="account-grid">
                  {ordered.slice(0, 8).map(([k, v]) => (
                    <div key={k} className="account-row">
                      <dt>{LABELS[k] || k.replace(/_/g, " ")}</dt>
                      <dd>{formatValue(k, v)}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="muted">
                  {info?.name || "Provider"} accepted the key
                  {state.syncedToSeanime ? " and it is active in Seanime." : "."}
                </p>
              )}
              <div className="account-actions">
                <details className="raw-details">
                  <summary>Raw response</summary>
                  <pre className="code-block">{JSON.stringify(account, null, 2)}</pre>
                </details>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
