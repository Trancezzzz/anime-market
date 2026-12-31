import type { DebridProviderId } from "../types";

export interface DebridProviderInfo {
  id: DebridProviderId;
  name: string;
  tag: string;
  keyUrl: string;
  keyLinkLabel: string;
  placeholder: string;
}

export const DEBRID_PROVIDERS: DebridProviderInfo[] = [
  {
    id: "torbox",
    name: "TorBox",
    tag: "Torrents + usenet cache",
    keyUrl: "https://torbox.app/settings",
    keyLinkLabel: "torbox.app/settings",
    placeholder: "Paste your TorBox API key…",
  },
  {
    id: "realdebrid",
    name: "Real-Debrid",
    tag: "Wide hoster support",
    keyUrl: "https://real-debrid.com/apitoken",
    keyLinkLabel: "real-debrid.com/apitoken",
    placeholder: "Paste your Real-Debrid API token…",
  },
  {
    id: "alldebrid",
    name: "AllDebrid",
    tag: "Hosters + torrents",
    keyUrl: "https://alldebrid.com/apikeys/",
    keyLinkLabel: "alldebrid.com/apikeys",
    placeholder: "Paste your AllDebrid API key…",
  },
  {
    id: "premiumize",
    name: "Premiumize",
    tag: "Cloud + usenet",
    keyUrl: "https://www.premiumize.me/account",
    keyLinkLabel: "premiumize.me/account",
    placeholder: "Paste your Premiumize API key…",
  },
];

export function getDebridProvider(id: string | null | undefined): DebridProviderInfo | null {
  return DEBRID_PROVIDERS.find((p) => p.id === id) || null;
}

export function debridProviderName(id: string | null | undefined): string {
  return getDebridProvider(id)?.name || "";
}
