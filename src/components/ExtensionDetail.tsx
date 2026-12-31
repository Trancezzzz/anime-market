import { useEffect, useMemo, useRef, useState } from "react";
import type { ConfigField, Extension, ExtensionConfig } from "../types";
import { ExtIcon } from "./ExtIcon";
import { prettyType } from "./ExtensionCard";

interface Props {
  ext: Extension;
  installed: boolean;
  config: ExtensionConfig;
  serverConnected?: boolean;
  busy?: boolean;
  permissionsPending?: boolean;
  onClose: () => void;
  onToggleInstall: () => void | Promise<void>;
  onGrantPermissions?: () => void | Promise<void>;
  onSaveConfig: (values: ExtensionConfig) => Promise<{ ok: boolean; error?: string }> | void;
  onRemove?: () => void;
  onToast: (msg: string) => void;
}

function optionValue(o: { value: string; label?: string } | string) {
  return typeof o === "string" ? o : o.value;
}
function optionLabel(o: { value: string; label?: string } | string) {
  return typeof o === "string" ? o : o.label || o.value;
}

// Seanime stores every user-config value as a string and supports three field
// types: "text", "switch" and "select" (see internal/extension/extension.go).
function fieldKind(field: ConfigField): "text" | "switch" | "select" {
  const t = String(field.type || "text").toLowerCase();
  if (t === "switch" || t === "boolean" || t === "bool" || t === "checkbox") return "switch";
  if (t === "select") return "select";
  return "text";
}

function defaultFor(field: ConfigField): string {
  const kind = fieldKind(field);
  if (kind === "switch") {
    if (typeof field.default === "boolean") return String(field.default);
    const d = String(field.default ?? "false").toLowerCase();
    return d === "true" || d === "1" ? "true" : "false";
  }
  if (field.default !== undefined && field.default !== null) return String(field.default);
  if (kind === "select" && field.options?.length) return optionValue(field.options[0]);
  return "";
}

function buildInitialConfig(ext: Extension, saved: ExtensionConfig): ExtensionConfig {
  const out: ExtensionConfig = {};
  for (const f of ext.userConfig.fields) {
    const fromSaved = saved[f.name];
    out[f.name] = fromSaved !== undefined && fromSaved !== null ? String(fromSaved) : defaultFor(f);
  }
  return out;
}

export function ExtensionDetail({
  ext,
  installed,
  config,
  serverConnected = false,
  busy = false,
  permissionsPending = false,
  onClose,
  onToggleInstall,
  onGrantPermissions,
  onSaveConfig,
  onRemove,
  onToast,
}: Props) {
  const [values, setValues] = useState<ExtensionConfig>(() => buildInitialConfig(ext, config));
  const [showOutput, setShowOutput] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setValues(buildInitialConfig(ext, config));
  }, [ext.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const configVersion = Number(ext.userConfig.version ?? 1) || 1;

  // Matches the body Seanime's POST /api/v1/extensions/user-config expects:
  // { id, version, values: { [fieldName]: string } }
  const exportPayload = useMemo(
    () =>
      JSON.stringify(
        {
          id: ext.id,
          version: configVersion,
          values,
        },
        null,
        2
      ),
    [ext.id, configVersion, values]
  );

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      onToast(`${label} copied`);
    } catch {
      onToast("Clipboard unavailable");
    }
  }

  function download() {
    const blob = new Blob([exportPayload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${ext.id}.config.json`;
    a.click();
    URL.revokeObjectURL(url);
    onToast("Config downloaded");
  }

  async function save() {
    setSaving(true);
    try {
      const result = await onSaveConfig(values);
      if (result && !result.ok) {
        onToast(result.error || "Saved in browser, but Seanime rejected the config");
      } else {
        onToast(serverConnected ? "Saved to browser + Seanime" : "Configuration saved");
      }
    } finally {
      setSaving(false);
    }
  }

  function set(name: string, value: string) {
    setValues((v) => ({ ...v, [name]: value }));
  }

  const fields = ext.userConfig.fields;

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal modal-detail" role="dialog" aria-modal="true">
        <button className="modal-x" onClick={onClose} aria-label="Close">
          ✕
        </button>

        <header className="detail-head">
          <ExtIcon ext={ext} size={72} />
          <div>
            <div className="detail-badges">
              <span className="badge badge-type">{prettyType(ext.type)}</span>
              {installed && <span className="badge badge-installed">Installed</span>}
            </div>
            <h2>{ext.name}</h2>
            <p className="detail-sub">
              by {ext.author} · v{ext.version}
              {ext.semverConstraint ? ` · requires Seanime ${ext.semverConstraint}` : ""}
            </p>
          </div>
        </header>

        <p className="detail-desc">{ext.description || "No description provided."}</p>

        {permissionsPending && (
          <div className="detail-section" style={{ borderColor: "#f5c542", background: "rgba(245,197,66,0.08)" }}>
            <div className="section-head">
              <h4>Permissions required</h4>
            </div>
            <p className="detail-config-hint" style={{ marginTop: 0 }}>
              Seanime keeps this plugin unloaded until its AniList + storage permissions are granted.
              Grant them here so the plugin shows up under Plugins and loads its settings.
            </p>
            {onGrantPermissions && (
              <div className="detail-form-actions">
                <button className="btn btn-primary" onClick={onGrantPermissions} disabled={busy}>
                  {busy ? "Granting…" : "Grant permissions"}
                </button>
              </div>
            )}
          </div>
        )}

        <div className="detail-links">
          <button
            className="linkish"
            onClick={() => copy(ext.manifestURI, "Manifest URL")}
            title={ext.manifestURI}
          >
            <span className="linkish-label">Manifest URL</span>
            <span className="linkish-value">{ext.manifestURI}</span>
            <span className="linkish-copy">Copy</span>
          </button>
          {ext.payloadURI && (
            <button
              className="linkish"
              onClick={() => copy(ext.payloadURI, "Payload URL")}
              title={ext.payloadURI}
            >
              <span className="linkish-label">Payload URL</span>
              <span className="linkish-value">{ext.payloadURI}</span>
              <span className="linkish-copy">Copy</span>
            </button>
          )}
        </div>

        <section className="detail-section">
          <div className="section-head">
            <h4>Configuration</h4>
            <span className="muted">
              {fields.length
                ? `${fields.length} field${fields.length === 1 ? "" : "s"} · version ${configVersion}`
                : "No user config required"}
            </span>
          </div>

          {fields.length === 0 ? (
            <p className="empty-config">
              This extension runs out of the box — nothing to configure.
            </p>
          ) : (
            <div className="form-grid">
              {fields.map((f) => {
                const val = values[f.name] ?? defaultFor(f);
                const label = f.label || f.name;
                const kind = fieldKind(f);

                if (kind === "switch") {
                  const on = val === "true";
                  return (
                    <label key={f.name} className="field field-switch">
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={(e) => set(f.name, e.target.checked ? "true" : "false")}
                      />
                      <span className="switch-ui" aria-hidden="true" />
                      <span className="field-label">{label}</span>
                    </label>
                  );
                }

                if (kind === "select") {
                  return (
                    <label key={f.name} className="field">
                      <span className="field-label">{label}</span>
                      <select value={val} onChange={(e) => set(f.name, e.target.value)}>
                        {(f.options || []).map((o) => (
                          <option key={optionValue(o)} value={optionValue(o)}>
                            {optionLabel(o)}
                          </option>
                        ))}
                      </select>
                    </label>
                  );
                }

                return (
                  <label key={f.name} className="field">
                    <span className="field-label">{label}</span>
                    <input
                      type="text"
                      value={val}
                      spellCheck={false}
                      onChange={(e) => set(f.name, e.target.value)}
                    />
                  </label>
                );
              })}
            </div>
          )}

          {fields.length > 0 && (
            <>
              <div className="detail-form-actions">
                <button className="btn btn-primary" onClick={save} disabled={saving}>
                  {saving ? "Saving…" : serverConnected ? "Save + push to Seanime" : "Save configuration"}
                </button>
                <button className="btn btn-ghost" onClick={() => setShowOutput((s) => !s)}>
                  {showOutput ? "Hide JSON" : "View JSON"}
                </button>
                <button className="btn btn-ghost" onClick={download}>
                  Download
                </button>
              </div>
              <p className="detail-config-hint">
                {serverConnected
                  ? "Saved locally and pushed straight into your connected Seanime server via POST /api/v1/extensions/user-config."
                  : "Config values use the same shape Seanime's POST /api/v1/extensions/user-config expects — copy them into the extension's config panel in Seanime, or connect a local server to push them automatically."}
              </p>
            </>
          )}

          {showOutput && <pre className="code-block">{exportPayload}</pre>}
        </section>

        <footer className="detail-foot">
          {onRemove && !ext.builtin ? (
            <button className="btn btn-danger-ghost" onClick={onRemove}>
              Remove from marketplace
            </button>
          ) : (
            <span className="muted">
              {ext.builtin ? "Built-in marketplace listing" : "Added by manifest URL"}
            </span>
          )}
          <button
            className={`btn ${installed ? "btn-installed" : "btn-primary"}`}
            onClick={onToggleInstall}
            disabled={busy}
          >
            {busy
              ? "Talking to Seanime…"
              : serverConnected
              ? installed
                ? "Uninstall from Seanime"
                : "Install in Seanime"
              : installed
              ? "Installed ✓"
              : "Mark as installed"}
          </button>
        </footer>
      </div>
    </div>
  );
}
