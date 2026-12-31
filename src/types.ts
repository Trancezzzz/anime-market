export interface ConfigField {
  type: string;
  name: string;
  label?: string;
  default?: string | number | boolean;
  options?: Array<{ value: string; label?: string } | string>;
}

export interface UserConfig {
  version?: number;
  requiresConfig?: boolean;
  fields: ConfigField[];
}

export interface Extension {
  id: string;
  name: string;
  description: string;
  version: string;
  author: string;
  type: string;
  language: string;
  lang: string;
  semverConstraint: string;
  icon: string;
  manifestURI: string;
  payloadURI: string;
  userConfig: UserConfig;
  _sourceUrl: string;
  builtin: boolean;
}

export type ExtensionConfig = Record<string, string>;

export type DebridProviderId = "torbox" | "realdebrid" | "alldebrid" | "premiumize";

export interface DebridAccount {
  [key: string]: unknown;
}

export type DebridStatus = "idle" | "checking" | "valid" | "invalid" | "saved" | "saving";

export interface DebridState {
  provider: DebridProviderId | "";
  /** Raw key only for local-only storage; empty when the key lives in Seanime. */
  apiKey: string;
  hasKey: boolean;
  maskedKey: string;
  enabled: boolean;
  includeDebridStreamInLibrary: boolean;
  streamAutoSelect: boolean;
  streamPreferredResolution: string;
  status: DebridStatus;
  account?: DebridAccount | null;
  error?: string | null;
  /** True when settings came from / were pushed to a local Seanime server. */
  syncedToSeanime: boolean;
}

export interface DebridPublicSettings {
  exists: boolean;
  enabled: boolean;
  provider: DebridProviderId | "";
  hasApiKey: boolean;
  maskedKey: string;
  includeDebridStreamInLibrary: boolean;
  streamAutoSelect: boolean;
  streamPreferredResolution: string;
}

export interface DebridFormValues {
  provider: DebridProviderId;
  apiKey: string;
  enabled: boolean;
  includeDebridStreamInLibrary: boolean;
  streamAutoSelect: boolean;
  streamPreferredResolution: string;
}
