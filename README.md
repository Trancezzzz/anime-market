# Anime Market — Seanime Extensions Marketplace

A small local marketplace for [Seanime](https://seanime.app) torrent-provider extensions, with a built-in TorBox API key connector. It also publishes the two catalog files Seanime itself can consume.

- **Live (GitHub Pages):** <https://trancezzzz.github.io/anime-market/>
- **Repo:** <https://github.com/Trancezzzz/anime-market>
- **Seanime Marketplace URL:** `https://raw.githubusercontent.com/Trancezzzz/anime-market/refs/heads/main/marketplace.json`
- **Seanime Repository URL:** `https://raw.githubusercontent.com/Trancezzzz/anime-market/refs/heads/main/repository.json`

## Included listings

| Extension | Manifest |
| --- | --- |
| **Nyaa** v2.1.0 (Island) | `https://island.clap.ing/api/extensions/anime-torrent-providers/nyaa/nyaa.json` |
| **AnimeTosho (NEW)** v2.5.3 (Faddix, Island) | `https://raw.githubusercontent.com/faddix/seanime-animetosho-new/main/animetosho-new.json` |

Manifests are fetched live from their source — nothing is bundled or modified.

## How Seanime's marketplace works

- Seanime's **Extensions → Marketplace** tab fetches a marketplace URL and expects a JSON array of extension listing objects (`id`, `name`, `description`, `author`, `manifestURI`, `icon`, `type`, `language`, `lang`, `website`). The default is `marketplace.json` from `5rahim/seanime-extensions`; the URL can be changed in the Marketplace's **Repository URL** dialog and is stored in `localStorage` under `marketplace-url`.
- Installing a listing calls `POST /api/v1/extensions/external/install` with a `manifestUri`. Seanime fetches that manifest, downloads the TypeScript/JavaScript/Go payload from `payloadURI` (or inline `payload`), validates it, and writes the extension to `<data dir>/extensions/<id>.json`. A manifest needs `id`, `name`, `version`, `language`, `type`, `author` and a payload.
- **Add Extension → Install from repository** accepts a JSON file `{ "urls": ["<manifest uri>", ...] }` and installs each non-plugin extension found there.
- Extensions with `userConfig.fields` prompt for values after install. Field types are `text`, `switch` and `select`; every value is stored as a **string** in `{"version": N, "values": {...}}` and posted to `POST /api/v1/extensions/user-config`. Version mismatches invalidate the saved config.
- **TorBox** is a built-in Seanime debrid provider (configured in Seanime's settings, `https://api.torbox.app/v1/api`, Bearer key). Anime Market's TorBox panel is a separate helper that verifies the key against `/user/me` and shows account details.

### Which URL goes where

| Where in Seanime | What it accepts | Use |
| --- | --- | --- |
| Extensions → Marketplace → **Change repository** | JSON **array** of listings (`marketplace.json`) | `.../refs/heads/main/marketplace.json` |
| Extensions → Add → **Manifest URL** | A single extension manifest | `https://island.clap.ing/api/extensions/anime-torrent-providers/nyaa/nyaa.json` etc. |
| Extensions → Add → **Install from repository** | JSON **object** `{ "urls": [...] }` | `.../refs/heads/main/repository.json` |

The official default marketplace (`5rahim/seanime-extensions/marketplace.json`) currently lists 57 plugins and 11 custom sources and **zero** anime torrent providers, so its "Anime Torrents" tab is empty. Pointing **Change repository** at Anime Market's `marketplace.json` fills that tab with Nyaa and AnimeTosho (NEW). Our listing entries use the exact same key set as the official ones (`id`, `name`, `description`, `author`, `manifestURI`, `icon`, `type`, `language`, `lang`, `website`) — no extra fields.

> On the static GitHub Pages build, the catalog, config editor and install tracking all work in the browser (manifests are fetched directly — both sources allow CORS). **TorBox key verification** needs the Node backend because TorBox only sends CORS headers to `torbox.app` origins; on Pages the key is saved locally and marked unverified. Run locally (`npm run dev`) or deploy the server for live verification and account details.

## Features

- **Catalog** with search, type filter, and All / Available / Installed tabs
- **Dynamic config forms** generated from each manifest's `userConfig.fields` (Seanime's `text` / `switch` / `select`, string values)
- **Install tracking** + per-extension config saved in `localStorage`; copy or download config JSON in Seanime's `user-config` request shape
- **Use in Seanime** panel with copyable Marketplace URL and Repository URL
- **Local Seanime server connection** — auto-detects `127.0.0.1:43211` through the Node backend, reflects real installed state, installs/uninstalls in Seanime, pushes config to Seanime, and explains iOS (Server app / Tenji) setups
- **LAN binding** (`0.0.0.0` + printed LAN URLs) so the app can be opened from an iPhone on the same Wi-Fi
- **Add any extension** by manifest URL (validated, persisted to `data/user-extensions.json` server-side or `localStorage` on static hosting)
- **TorBox API key input** — verified against `https://api.torbox.app/v1/api/user/me`, shows account details (plan, expiry, etc.), reveal/hide key, disconnect. The key is stored only in your browser.

## Run

```bash
npm install

# development (Express API + Vite middleware, single process)
npm run dev

# production
npm run build
npm start
```

Open <http://localhost:5173>. The server listens on `0.0.0.0` by default and prints LAN URLs (e.g. `http://192.168.1.50:5173`) so an iPhone on the same Wi-Fi can open the app in Safari.

### Local Seanime server integration

When the Node backend is running, Anime Market auto-detects a Seanime server and proxies extension actions to it through the server side (avoiding CORS and the trusted-local-origin guard):

| Env var | Default | Purpose |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | Bind address (set `127.0.0.1` for local-only) |
| `PORT` | `5173` | Anime Market port |
| `SEANIME_URL` | `http://127.0.0.1:43211` | Running Seanime server (desktop, or Server (Mobile) app) |
| `SEANIME_PASSWORD` | *(empty)* | Seanime server password if set (sent as `X-Seanime-Token: sha256(password)`) |

When connected, the UI shows **Connected · vX.Y.Z**, the Installed tab reflects what is actually installed in Seanime (`POST /api/v1/extensions/all`), the detail modal button becomes **Install in Seanime / Uninstall from Seanime** (`/api/v1/extensions/external/install` / `uninstall`), and **Save + push to Seanime** posts values to `/api/v1/extensions/user-config`. This works for Seanime desktop and for the **Seanime Server (Mobile) app on iOS/Android** (which runs at `127.0.0.1:43211` on the device).

### iOS

- **Standalone Seanime Server (Mobile) app on iPhone/iPad:** start the server → **Extension Marketplace** (profile menu) → gear icon (top right) → paste the **Marketplace** raw URL (`marketplace.json`) into **Marketplace URL** → Save. The app reads this from its own storage and asks the local server to fetch the list. The Marketplace tab only has torrent providers under **Anime Torrents**; Manga / Streaming / Custom stay empty.
- **Server app's embedded web UI:** open `http://127.0.0.1:43211` → Extensions → Marketplace → **Change repository** → paste the same `marketplace.json` URL. This uses browser `localStorage` and is **separate** from the app's gear setting — set it in whichever UI you browse.
- **Gotchas:** the Marketplace URL must point to `marketplace.json` (a JSON **array**). `repository.json` is `{ "urls": [...] }` and is only for *Add extension → Install from repository* in the web UI; pasting it into the marketplace URL fails with `failed to unmarshal marketplace extension`, and the mobile app then shows an empty list in every category (including Installed). Clear the field fully before pasting, and check the app's **Logs** screen for `marketplace:` lines if it stays empty.
- **Tenji:** Tenji has no extensions screen of its own — install providers through the Server app's Extension Marketplace, then Tenji picks them up from the same local server.
- **PC Seanime server + Tenji on iPhone:** run `npm run dev` on the PC (binds `0.0.0.0`) and open the printed LAN URL in iPhone Safari; installs and config saves are proxied to the PC's Seanime server.
- **TorBox on iOS:** means nothing extra here — Seanime has TorBox built in under Settings → Debrid (use your API key there). The TorBox panel on the static Pages build only stores the key locally; live verification needs the Node backend.

> On the static GitHub Pages build, the catalog, config editor and install tracking all work in the browser (manifests are fetched directly — both sources allow CORS); the **Local Seanime server** card shows "Static build" and installs are local-only. **TorBox key verification** also needs the Node backend because TorBox only sends CORS headers to `torbox.app` origins; on Pages the key is saved locally and marked unverified.

## API

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/extensions` | Fetch all catalog manifests |
| `POST` | `/api/extensions` | Add extension `{ "manifestURI": "https://..." }` |
| `DELETE` | `/api/extensions` | Remove a user-added extension `{ "manifestURI": "https://..." }` |
| `POST` | `/api/extensions/refresh` | Clear manifest cache (all or one URL) |
| `POST` | `/api/torbox/verify` | Verify a TorBox key `{ "apiKey": "..." }` |
| `GET` | `/api/seanime/status` | Proxy Seanime `/api/v1/status` (reachability, version, user) |
| `GET` | `/api/seanime/extensions` | List installed / disabled / invalid extensions from Seanime |
| `POST` | `/api/seanime/install` | Install in Seanime `{ "id": "nyaa" }` or `{ "manifestURI": "..." }` |
| `POST` | `/api/seanime/uninstall` | Uninstall from Seanime `{ "id": "nyaa" }` |
| `GET` | `/api/seanime/config/:id` | Read Seanime user config for an extension |
| `POST` | `/api/seanime/config` | Save user config in Seanime `{ "id", "version", "values" }` |
| `GET` | `/marketplace.json` | Seanime-compatible marketplace catalog |
| `GET` | `/repository.json` | Seanime-compatible repository (`{ "urls": [...] }`) |
