import { useState } from "react";
import type { Extension } from "../types";

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
}

export function ExtIcon({
  ext,
  size = 56,
}: {
  ext: Pick<Extension, "name" | "icon">;
  size?: number;
}) {
  const [failed, setFailed] = useState(false);
  const showImg = ext.icon && !failed;

  return (
    <div
      className="ext-icon"
      style={{ width: size, height: size, borderRadius: Math.max(12, size * 0.28) }}
    >
      {showImg ? (
        <img
          src={ext.icon}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : (
        <span style={{ fontSize: size * 0.34 }}>{initials(ext.name) || "EX"}</span>
      )}
    </div>
  );
}
