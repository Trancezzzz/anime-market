# Anime Market — Seanime Extensions Marketplace

A small local marketplace for [Seanime](https://seanime.app) torrent-provider extensions, with a built-in TorBox API key connector.

- **Live (GitHub Pages):** <https://trancezzzz.github.io/anime-market/>
- **Repo:** <https://github.com/Trancezzzz/anime-market>

> On the static GitHub Pages build, the catalog, config editor and install tracking all work in the browser (manifests are fetched directly — both sources allow CORS). **TorBox key verification** needs the Node backend because TorBox only sends CORS headers to `torbox.app` origins; on Pages the key is saved locally and marked unverified. Run locally (`npm run dev`) or deploy the server for live verification and account details.

## Included listings

| Extension | Manifest |
| --- | --- |
| **Nyaa** v2.1.0 (Island) | `https://island.clap.ing/api/extensions/anime-torrent-providers/nyaa/nyaa.json` |
| **AnimeTosho (NEW)** v2.5.3 (Faddix, Island) | `https://raw.githubusercontent.com/faddix/seanime-animetosho-new/main/animetosho-new.json` |

Manifests are fetched live from their source — nothing is bundled or modified.

## Features

- **Catalog** with search, type filter, and All / Available / Installed tabs
- **Dynamic config forms** generated from each manifest's `userConfig.fields` (text, select, number, boolean)
- **Install tracking** + per-extension config saved in `localStorage`; copy or download config JSON
- **Add any extension** by manifest URL (validated server-side, persisted to `data/user-extensions.json`)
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

## Installing in Seanime

Anime Market is a helper: mark an extension installed here, copy its manifest URL and config JSON from the detail view, then add the manifest URL in Seanime's extension settings and paste in the configuration.
