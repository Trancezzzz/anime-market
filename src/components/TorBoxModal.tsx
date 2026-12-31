import { useEffect, useRef, useState } from "react";
import type { TorBoxAccount, TorBoxState } from "../types";

interface Props {
  state: TorBoxState;
  onClose: () => void;
  onVerify: (apiKey: string) => Promise<boolean>;
  onDisconnect: () => void;
}

const LABELS: Record<string, string> = {
  email: "Email",
  plan: "Plan",
  customer_id: "Customer ID",
  user_id: "User ID",
  id: "User ID",
  premium_expires_at: "Premium expires",
  premium_expiry: "Premium expires",
  created_at: "Account created",
  updated_at: "Last updated",
  is_premium: "Premium",
  subscription_status: "Subscription",
  referral_code: "Referral code",
};

function formatValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (key.toLowerCase().includes("expire") || key.toLowerCase().includes("_at")) {
    const d = new Date(typeof value === "number" ? value * 1000 : String(value));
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

export function TorBoxModal({ state, onClose, onVerify, onDisconnect }: Props) {
  const [key, setKey] = useState(state.apiKey || "");
  const [show, setShow] = useState(false);
  const [revealAccount, setRevealAccount] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    setKey(state.apiKey || "");
  }, [state.apiKey]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = key.trim();
    if (!trimmed) return;
    await onVerify(trimmed);
  }

  const account = (state.account || null) as TorBoxAccount | null;
  const entries = account
    ? Object.entries(account).filter(
        ([, v]) => v !== null && typeof v !== "object"
      )
    : [];
  const ordered = [
    ...entries.filter(([k]) => k in LABELS),
    ...entries.filter(([k]) => !(k in LABELS)),
  ];
  const maskedKey =
    state.apiKey.length > 8
      ? `${state.apiKey.slice(0, 4)}••••••••${state.apiKey.slice(-4)}`
      : "••••••••";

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
                d="M6 20.5c3.5-6 8.5-9 13-9 2.6 0 4.7.9 6 2.4-1.6 6.4-7.2 10.1-13.2 10.1-2.5 0-4.5-.9-5.8-3.5Z"
                fill="currentColor"
                opacity=".9"
              />
              <path
                d="M19 11.5c.5-4 2.6-6.5 5.8-7.5-.4 3.4-2.2 6-5.8 7.5Z"
                fill="currentColor"
                opacity=".55"
              />
              <circle cx="13.5" cy="19.5" r="1.4" fill="#0b0a14" />
            </svg>
          </div>
          <div>
            <h2>TorBox Account</h2>
            <p className="detail-sub">
              Connect your TorBox API key to use it across installed extensions.
            </p>
          </div>
        </header>

        <form className="torbox-form" onSubmit={submit}>
          <label className="field">
            <span className="field-label">TorBox API key</span>
            <div className="key-input">
              <input
                ref={inputRef}
                type={show ? "text" : "password"}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder="Paste your TorBox API key…"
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
          </label>
          <div className="torbox-form-actions">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!key.trim() || state.status === "checking"}
            >
              {state.status === "checking" ? "Verifying…" : "Verify & save"}
            </button>
            {state.apiKey && (
              <button type="button" className="btn btn-danger-ghost" onClick={onDisconnect}>
                Disconnect
              </button>
            )}
          </div>
        </form>

        <div className="torbox-status">
          {state.status === "idle" && !state.apiKey && (
            <p className="torbox-hint">
              Get your key from{" "}
              <a href="https://torbox.app/settings" target="_blank" rel="noreferrer">
                torbox.app/settings
              </a>{" "}
              → API. The key is stored only in this browser and checked directly against
              TorBox's API.
            </p>
          )}

          {state.status === "checking" && (
            <div className="torbox-note note-checking">
              <span className="spinner" aria-hidden="true" /> Checking key with TorBox…
            </div>
          )}

          {state.status === "invalid" && (
            <div className="torbox-note note-error">
              <strong>Key rejected.</strong> {state.error || "TorBox did not accept this key."}
            </div>
          )}

          {state.status === "saved" && (
            <div className="torbox-account torbox-account-saved">
              <div className="account-top">
                <span className="status-pill status-saved">
                  <span className="pulse" /> Saved locally
                </span>
                <span className="muted mono">{maskedKey}</span>
              </div>
              <p className="torbox-saved-note">{state.error}</p>
            </div>
          )}

          {state.status === "valid" && account && (
            <div className="torbox-account">
              <div className="account-top">
                <span className="status-pill status-ok">
                  <span className="pulse" /> Connected
                </span>
                <span className="muted mono">{revealAccount ? state.apiKey : maskedKey}</span>
              </div>
              <dl className="account-grid">
                {ordered.slice(0, 8).map(([k, v]) => (
                  <div key={k} className="account-row">
                    <dt>{LABELS[k] || k.replace(/_/g, " ")}</dt>
                    <dd>{formatValue(k, v)}</dd>
                  </div>
                ))}
              </dl>
              {ordered.length === 0 && (
                <p className="muted">Key accepted. Account response contained no profile fields.</p>
              )}
              <div className="account-actions">
                <button
                  type="button"
                  className="linkish linkish-inline"
                  onClick={() => setRevealAccount((r) => !r)}
                >
                  <span className="linkish-copy">{revealAccount ? "Hide key" : "Reveal key"}</span>
                </button>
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
