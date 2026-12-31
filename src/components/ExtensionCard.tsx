import type { Extension } from "../types";
import { ExtIcon } from "./ExtIcon";

interface Props {
  ext: Extension;
  installed: boolean;
  onOpen: () => void;
  onInstall: () => void;
}

export function ExtensionCard({ ext, installed, onOpen, onInstall }: Props) {
  return (
    <article className="card">
      <div className="card-glow" aria-hidden="true" />
      <div className="card-top">
        <ExtIcon ext={ext} size={58} />
        <div className="card-badges">
          <span className="badge badge-type">{prettyType(ext.type)}</span>
          {installed && <span className="badge badge-installed">Installed</span>}
        </div>
      </div>

      <div className="card-body">
        <h3 className="card-title">{ext.name}</h3>
        <p className="card-author">
          by {ext.author} <span className="dot">·</span> v{ext.version}
        </p>
        <p className="card-desc">{ext.description || "No description provided."}</p>
      </div>

      <div className="card-meta">
        <span className="chip">{ext.language || "unknown"}</span>
        {ext.lang && <span className="chip">{ext.lang}</span>}
        {ext.semverConstraint && <span className="chip">Seanime {ext.semverConstraint}</span>}
        {ext.userConfig.requiresConfig && <span className="chip chip-warn">Needs config</span>}
      </div>

      <div className="card-actions">
        <button className="btn btn-ghost" onClick={onOpen}>
          Details
        </button>
        <button
          className={`btn ${installed ? "btn-installed" : "btn-primary"}`}
          onClick={onInstall}
        >
          {installed ? "Installed ✓" : "Install"}
        </button>
      </div>
    </article>
  );
}

export function prettyType(type: string) {
  return type
    .split("-")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}
