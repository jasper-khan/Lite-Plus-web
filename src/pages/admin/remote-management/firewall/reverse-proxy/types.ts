export type ReverseProxyEngine = "caddy" | "nginx";
export type ReverseProxyDeployMode = "direct" | "proxy";
export type ReverseProxyCertMode = "reuse" | "issue";
export type ReverseProxySiteRuntime = "active" | "waiting_cert" | "disabled" | "error";

export type ReverseProxySite = {
  id: string;
  enabled: boolean;
  domain: string;
  upstream: string;
  listen_port: number;
  redirect_http: boolean;
  deploy_mode: ReverseProxyDeployMode;
  cert_mode: ReverseProxyCertMode;
  cert_id?: string;
  cert_key?: string;
  protect: boolean;
  protection_group_id?: string;
};

export type ReverseProxyConfig = {
  revision: number;
  enabled: boolean;
  engine: ReverseProxyEngine | "";
  sites: ReverseProxySite[];
};

export type ReverseProxyEngineInfo = {
  installed: boolean;
  version?: string;
  active: boolean;
  enabled: boolean;
  bin_path?: string;
  config_path?: string;
  config_exists: boolean;
  warning?: string;
};

export type ReverseProxyPortInfo = {
  port: number;
  in_use: boolean;
  process?: string;
};

export type ReverseProxyCapability = {
  platform: string;
  linux: boolean;
  privileged: boolean;
  package_manager?: string;
  caddy: ReverseProxyEngineInfo;
  nginx: ReverseProxyEngineInfo;
  ports?: ReverseProxyPortInfo[];
  active_engine?: string;
  missing?: string[];
  manual_hints?: string[];
};

export type ReverseProxySiteStatus = {
  id: string;
  domain: string;
  status: ReverseProxySiteRuntime;
  error?: string;
  cert_not_after?: string;
};

export type RootCertOption = {
  id: string;
  domain: string;
  status: string;
  issuer?: string;
  not_after?: string | null;
  auto_renew?: boolean;
};

export type NodeCertOption = {
  id: string;
  domain: string;
  root_cert_id?: string;
  share_domain?: string;
  cover_wildcard?: boolean;
  source: string;
  status: string;
  issuer?: string;
  not_after?: string | null;
  auto_renew?: boolean;
  last_error?: string;
};

export type ProtectionGroupOption = {
  id: string;
  name: string;
  enabled: boolean;
};

export type ReverseProxyInstallResult = {
  status: string;
  error?: string;
  engine?: string;
  installed?: boolean;
  skipped_install?: boolean;
};

export type ReverseProxyView = {
  uuid: string;
  name: string;
  config: ReverseProxyConfig;
  delivery_status?: string;
  delivery_error?: string;
  applied_revision?: number;
  capability?: ReverseProxyCapability | null;
  site_statuses?: ReverseProxySiteStatus[];
  supported?: boolean;
  unavailable?: string;
  linux?: boolean;
  cf_token_configured?: boolean;
  acme_email_configured?: boolean;
  root_certs?: RootCertOption[];
  node_certs?: NodeCertOption[];
  protection_groups?: ProtectionGroupOption[];
  protection?: {
    enabled?: boolean;
    runtime_ready?: boolean;
    runtime_enabled?: boolean;
    delivery_status?: string;
    delivery_error?: string;
    revision?: number;
    applied_revision?: number;
    policies?: Record<string, { enabled: boolean; mode: "observe" | "enforce" }>;
  };
  install_result?: ReverseProxyInstallResult;
  install_pending?: boolean;
  next_grant?: string;
  expires_at?: string;
};
