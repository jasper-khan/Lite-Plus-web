import type {
  NodeCertOption,
  ReverseProxyCapability,
  ReverseProxyConfig,
  ReverseProxyEngine,
  ReverseProxySite,
  ReverseProxySiteStatus,
  ReverseProxyView,
  RootCertOption,
} from "./types";

export function normalizeDomainInput(raw: string): string {
  return raw.trim().toLowerCase().replace(/\.$/, "");
}

export function validateReverseProxyDomain(raw: string): boolean {
  if (/["';/\\*\r\n\t]/.test(raw)) return false;
  const d = normalizeDomainInput(raw);
  if (!d || d.length > 235 || d.includes("..") || /[\x00-\x20\x7f]/.test(d)) return false;
  const labels = d.split(".");
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (!label || label.length > 63 || label.startsWith("-") || label.endsWith("-")) return false;
    if (!/^[a-z0-9-]+$/.test(label)) return false;
  }
  const tld = labels[labels.length - 1];
  return tld.length >= 2 && /[a-z]/.test(tld);
}

export function validateReverseProxyUpstream(raw: string): boolean {
  if (/[\r\n\t\x00]/.test(raw)) return false;
  const s = raw.trim();
  if (!s || s.length > 253 || /[\x00-\x20\x7f]/.test(s)) return false;
  if (s.includes("://") || /[/?#;"'*\\]/.test(s)) return false;
  let host = "";
  let portStr = "";
  if (s.startsWith("[")) {
    const end = s.indexOf("]");
    if (end < 2 || s[end + 1] !== ":") return false;
    host = s.slice(1, end);
    portStr = s.slice(end + 2);
    if (!host.includes(":")) return false;
  } else {
    const idx = s.lastIndexOf(":");
    if (idx <= 0 || s.indexOf(":") !== idx) return false;
    host = s.slice(0, idx);
    portStr = s.slice(idx + 1);
  }
  if (!/^\d+$/.test(portStr)) return false;
  const port = Number(portStr);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return false;
  if (host.includes(":")) return /^[0-9a-fA-F:]+$/.test(host);
  if (host.includes("..")) return false;
  return host.split(".").every(
    (label) => label.length >= 1 && label.length <= 63 && !label.startsWith("-") && !label.endsWith("-") && /^[a-zA-Z0-9_-]+$/.test(label),
  );
}

export function validateReverseProxyPort(port: number): boolean {
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

export function hostCoveredByRoot(rootDomain: string, host: string): boolean {
  const root = normalizeDomainInput(rootDomain).replace(/^\*\./, "");
  const d = normalizeDomainInput(host);
  if (!root || !d) return false;
  if (d === root) return true;
  if (!d.endsWith("." + root)) return false;
  const rest = d.slice(0, -(root.length + 1));
  return Boolean(rest) && !rest.includes(".");
}

export type CertOption = {
  id: string;
  kind: "root" | "node";
  domain: string;
  label: string;
  notAfter?: string | null;
};

export function matchingCertOptions(
  domain: string,
  rootCerts: RootCertOption[] = [],
  nodeCerts: NodeCertOption[] = [],
): CertOption[] {
  const target = normalizeDomainInput(domain);
  const out: CertOption[] = [];
  for (const c of nodeCerts) {
    if (c.status !== "issued") continue;
    const base = normalizeDomainInput(c.domain);
    const covers = !target || base === target || ((Boolean(c.cover_wildcard) || c.source === "root") && hostCoveredByRoot(base, target));
    if (!covers) continue;
    out.push({
      id: c.id,
      kind: "node",
      domain: c.domain,
      label: `${c.cover_wildcard || c.source === "root" ? `*.${base}` : base}`,
      notAfter: c.not_after,
    });
  }
  for (const r of rootCerts) {
    if (r.status !== "issued") continue;
    const base = normalizeDomainInput(r.domain);
    if (target && !hostCoveredByRoot(base, target)) continue;
    if (nodeCerts.some((c) => c.root_cert_id === r.id && c.status === "issued")) continue;
    out.push({
      id: r.id,
      kind: "root",
      domain: r.domain,
      label: `*.${base}`,
      notAfter: r.not_after,
    });
  }
  return out;
}

export function engineInstalled(cap: ReverseProxyCapability | null | undefined, engine: ReverseProxyEngine): boolean {
  if (!cap) return false;
  return engine === "caddy" ? Boolean(cap.caddy?.installed) : Boolean(cap.nginx?.installed);
}

export function normalizeReverseProxyConfig(cfg?: Partial<ReverseProxyConfig> | null): ReverseProxyConfig {
  return {
    revision: cfg?.revision ?? 0,
    enabled: Boolean(cfg?.enabled),
    engine: cfg?.engine === "caddy" || cfg?.engine === "nginx" ? cfg.engine : "",
    sites: Array.isArray(cfg?.sites) ? cfg.sites : [],
  };
}

export function siteRuntimeStatus(view: ReverseProxyView | null | undefined, site: ReverseProxySite): ReverseProxySiteStatus {
  const found = view?.site_statuses?.find((item) => item.id === site.id);
  if (found) return found;
  if (!view?.config?.enabled || !site.enabled) {
    return { id: site.id, domain: site.domain, status: "disabled" };
  }
  return { id: site.id, domain: site.domain, status: "waiting_cert" };
}

export type ReverseProxyProtectionState =
  | "off"
  | "disabled"
  | "pending_runtime"
  | "failed"
  | "missing"
  | "observe"
  | "active";

export function siteProtectionState(
  view: ReverseProxyView | null | undefined,
  site: ReverseProxySite,
): ReverseProxyProtectionState {
  if (!site.protect) return "off";
  if (!site.enabled || view?.config?.enabled === false) return "disabled";
  const prot = view?.protection;
  if (!prot) return "pending_runtime";
  const pol = prot.policies?.[site.id];
  if (pol && !pol.enabled) return "disabled";
  if (prot.delivery_status === "failed" || prot.delivery_status === "unsupported") return "failed";
  if (prot.enabled === false) return "disabled";
  if (!prot.runtime_ready || !prot.runtime_enabled) return "pending_runtime";
  if (
    prot.delivery_status === "pending" ||
    prot.delivery_status === "queued" ||
    prot.delivery_status === "sent" ||
    ((prot.revision ?? 0) > 0 && (prot.applied_revision ?? 0) < (prot.revision ?? 0))
  ) {
    return "pending_runtime";
  }
  if (!pol) return "missing";
  if (site.deploy_mode === "proxy" || pol.mode === "observe") return "observe";
  return "active";
}

export function formatShortDate(raw?: string | null): string {
  if (!raw) return "—";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toISOString().slice(0, 10);
}
