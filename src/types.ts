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

export type ExtensionConfig = Record<string, string | number | boolean>;

export interface TorBoxAccount {
  [key: string]: unknown;
}

export interface TorBoxState {
  apiKey: string;
  status: "idle" | "checking" | "valid" | "invalid" | "saved";
  account?: TorBoxAccount | null;
  error?: string | null;
}
