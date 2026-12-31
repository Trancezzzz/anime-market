import { useEffect, useRef, useState } from "react";

interface Props {
  onClose: () => void;
  onAdd: (url: string) => Promise<{ ok: boolean; error?: string }>;
  onToast: (msg: string) => void;
}

export function AddExtensionModal({ onClose, onAdd, onToast }: Props) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = url.trim();
    if (!trimmed) return;
    setBusy(true);
    setError(null);
    const res = await onAdd(trimmed);
    setBusy(false);
    if (res.ok) {
      onToast("Extension added to catalog");
      onClose();
    } else {
      setError(res.error || "Could not add extension");
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal modal-add" role="dialog" aria-modal="true">
        <button className="modal-x" onClick={onClose} aria-label="Close">
          ✕
        </button>
        <h2>Add extension by manifest URL</h2>
        <p className="detail-sub">
          Point to any Seanime extension <code>.json</code> manifest. We fetch and validate it
          before adding it to your marketplace.
        </p>
        <form onSubmit={submit} className="add-form">
          <label className="field">
            <span className="field-label">Manifest URL</span>
            <input
              ref={inputRef}
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com/extensions/my-provider.json"
              spellCheck={false}
              required
            />
          </label>
          {error && <div className="torbox-note note-error">{error}</div>}
          <div className="torbox-form-actions">
            <button className="btn btn-primary" type="submit" disabled={busy || !url.trim()}>
              {busy ? "Fetching manifest…" : "Add to marketplace"}
            </button>
            <button className="btn btn-ghost" type="button" onClick={onClose}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
