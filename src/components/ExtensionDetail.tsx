import { useEffect, useMemo, useState } from "react";
import type { ConfigField, Extension, ExtensionConfig } from "../types";
import { ExtIcon } from "./ExtIcon";
import { prettyType } from "./ExtensionCard";

interface Props {
  ext: Extension;
  installed: boolean;
  config: ExtensionConfig;
  onClose: () => void;
  onToggleInstall: () => void;
  onSaveConfig: (values: ExtensionConfig) => void;
  onRemove?: () => void;
  onToast: (msg: string) => void;
}

function optionValue(o: { value: string; label?: string } | string) {
  return typeof o === "string" ? o : o.value;
}
function optionLabel(o: { value: string; label?: string } | string) {
  return typeof o === "string" ? o : o.label || o.value;
}

function defaultFor(field: ConfigField): string | number | boolean {
  if (field.default !== undefined) return field.default;
  if (field.type === "boolean" || field.type === "bool" || field.type === "checkbox") return false;
  if (field.type === "number") return 0;
  if (field.type === "select" && field.options?.length) return optionValue(field.options[0]);
  return "";
}

function buildInitialConfig(ext: Extension, saved: ExtensionConfig): ExtensionConfig {
  const out: ExtensionConfig = {};
  for (const f of ext.userConfig.fields) {
    out[f.name] = saved[f.name] !== undefined ? saved[f.name] : defaultFor(f);
  }
  return out;
}

export function ExtensionDetail({
  ext,
  installed,
  config,
  onClose,
  onToggleInstall,
  onSaveConfig,
  onRemove,
  onToast,
}: Props) {
  const [values, setValues] = useState<ExtensionConfig>(() => buildInitialConfig(ext, config));
  const [showOutput, setShowOutput] = useState(false);

  useEffect(() => {
    setValues(buildInitialConfig(ext, config));
  }, [ext.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const exportPayload = useMemo(
    () =>
      JSON.stringify(
        {
          id: ext.id,
          manifestURI: ext.manifestURI,
          payloadURI: ext.payloadURI,
          config: values,
        },
        null,
        2
      ),
    [ext, values]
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

  function save() {
    onSaveConfig(values);
    onToast("Configuration saved");
  }

  function set(name: string, value: string | number | boolean) {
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
                ? `${fields.length} field${fields.length === 1 ? "" : "s"}`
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
                const kind = f.type === "bool" || f.type === "checkbox" ? "boolean" : f.type;

                if (kind === "boolean") {
                  return (
                    <label key={f.name} className="field field-switch">
                      <input
                        type="checkbox"
                        checked={Boolean(val)}
                        onChange={(e) => set(f.name, e.target.checked)}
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
                      <select value={String(val)} onChange={(e) => set(f.name, e.target.value)}>
                        {(f.options || []).map((o) => (
                          <option key={optionValue(o)} value={optionValue(o)}>
                            {optionLabel(o)}
                          </option>
                        ))}
                      </select>
                    </label>
                  );
                }

                if (kind === "number") {
                  return (
                    <label key={f.name} className="field">
                      <span className="field-label">{label}</span>
                      <input
                        type="number"
                        value={Number(val)}
                        onChange={(e) => set(f.name, Number(e.target.value))}
                      />
                    </label>
                  );
                }

                return (
                  <label key={f.name} className="field">
                    <span className="field-label">{label}</span>
                    <input
                      type="text"
                      value={String(val)}
                      spellCheck={false}
                      onChange={(e) => set(f.name, e.target.value)}
                    />
                  </label>
                );
              })}
            </div>
          )}

          {fields.length > 0 && (
            <div className="detail-form-actions">
              <button className="btn btn-primary" onClick={save}>
                Save configuration
              </button>
              <button className="btn btn-ghost" onClick={() => setShowOutput((s) => !s)}>
                {showOutput ? "Hide JSON" : "View JSON"}
              </button>
              <button className="btn btn-ghost" onClick={download}>
                Download
              </button>
            </div>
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
          >
            {installed ? "Installed ✓" : "Install extension"}
          </button>
        </footer>
      </div>
    </div>
  );
}
