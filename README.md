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

Open <http://localhost:5173>.

## API

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/extensions` | Fetch all catalog manifests |
| `POST` | `/api/extensions` | Add extension `{ "manifestURI": "https://..." }` |
| `DELETE` | `/api/extensions` | Remove a user-added extension `{ "manifestURI": "https://..." }` |
| `POST` | `/api/extensions/refresh` | Clear manifest cache (all or one URL) |
| `POST` | `/api/torbox/verify` | Verify a TorBox key `{ "apiKey": "..." }` |
| `GET` | `/marketplace.json` | Seanime-compatible marketplace catalog |
| `GET` | `/repository.json` | Seanime-compatible repository (`{ "urls": [...] }`) |
