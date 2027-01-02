import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  engineInstalled,
  hostCoveredByRoot,
  matchingCertOptions,
  siteProtectionState,
  siteRuntimeStatus,
  validateReverseProxyDomain,
  validateReverseProxyPort,
  validateReverseProxyUpstream,
} from "../src/pages/admin/remote-management/firewall/reverse-proxy/model.ts";

const dir = path.dirname(fileURLToPath(import.meta.url));
const firewallPage = readFileSync(
  path.resolve(dir, "../src/pages/admin/remote-management/firewall.tsx"),
  "utf8",
);
const rpSection = readFileSync(
  path.resolve(dir, "../src/pages/admin/remote-management/firewall/reverse-proxy/index.tsx"),
  "utf8",
);
const envDialog = readFileSync(
  path.resolve(dir, "../src/pages/admin/remote-management/firewall/reverse-proxy/EnvironmentDialog.tsx"),
  "utf8",
);
const protectionSection = readFileSync(
  path.resolve(dir, "../src/pages/admin/remote-management/firewall/protection/index.tsx"),
  "utf8",
);

test("firewall page mounts reverse-proxy as the third lazy tab", () => {
  assert.match(firewallPage, /const FIREWALL_TABS = \["rules", "protection", "reverse-proxy"\] as const;/);
  assert.match(firewallPage, /ReverseProxySection/);
  assert.match(firewallPage, /warmReverseProxy/);
  assert.match(firewallPage, /firewall\.reverse_proxy\.tab/);
  assert.match(firewallPage, /tab !== "reverse-proxy"/);
  assert.match(firewallPage, /onOpenProtection=\{\(\) => setTab\("protection"\)\}/);
});

test("reverse proxy installs on demand and reuses already installed engines", () => {
  assert.match(rpSection, /ensureEngineReady/);
  assert.match(rpSection, /engineInstalled\(current\.capability, engine\)/);
  assert.match(rpSection, /install_skipped/);
  assert.match(envDialog, /reuse_existing/);
  assert.equal(engineInstalled({ platform: "linux", linux: true, privileged: true, caddy: { installed: true, active: true, enabled: true, config_exists: true }, nginx: { installed: false, active: false, enabled: false, config_exists: false } }, "caddy"), true);
  assert.equal(engineInstalled({ platform: "linux", linux: true, privileged: true, caddy: { installed: true, active: true, enabled: true, config_exists: true }, nginx: { installed: false, active: false, enabled: false, config_exists: false } }, "nginx"), false);
});

test("reverse proxy model validates domain, upstream, port and cert matching", () => {
  assert.equal(validateReverseProxyDomain("app.example.com"), true);
  assert.equal(validateReverseProxyDomain("*.example.com"), false);
  assert.equal(validateReverseProxyDomain("bad.example.com;"), false);
  assert.equal(validateReverseProxyDomain("localhost"), false);

  assert.equal(validateReverseProxyUpstream("127.0.0.1:8080"), true);
  assert.equal(validateReverseProxyUpstream("[::1]:3000"), true);
  assert.equal(validateReverseProxyUpstream("http://127.0.0.1:8080"), false);
  assert.equal(validateReverseProxyUpstream("127.0.0.1:8080/path"), false);
  assert.equal(validateReverseProxyUpstream("127.0.0.1:0"), false);
  assert.equal(validateReverseProxyUpstream("127.0.0.1:65536"), false);

  assert.equal(validateReverseProxyPort(443), true);
  assert.equal(validateReverseProxyPort(0), false);
  assert.equal(validateReverseProxyPort(70000), false);

  assert.equal(hostCoveredByRoot("example.com", "app.example.com"), true);
  assert.equal(hostCoveredByRoot("example.com", "a.b.example.com"), false);

  const options = matchingCertOptions(
    "app.example.com",
    [
      { id: "r1", domain: "example.com", status: "issued" },
      { id: "r2", domain: "other.org", status: "issued" },
    ],
    [
      { id: "n1", domain: "app.example.com", source: "acme", status: "issued" },
      { id: "n2", domain: "other.example.com", source: "acme", status: "issued" },
    ],
  );
  assert.deepEqual(options.map((o) => o.id), ["n1", "r1"]);

  assert.equal(
    siteRuntimeStatus(
      { uuid: "u", name: "n", config: { revision: 1, enabled: true, engine: "caddy", sites: [] }, site_statuses: [{ id: "s1", domain: "app.example.com", status: "active" }] },
      { id: "s1", enabled: true, domain: "app.example.com", upstream: "127.0.0.1:80", listen_port: 443, redirect_http: true, deploy_mode: "direct", cert_mode: "reuse", protect: true },
    ).status,
    "active",
  );
});

test("reverse proxy refresh forces a network read and edits keep the node switch", () => {
  // 08: manual refresh must bypass the view cache.
  assert.match(rpSection, /onClick=\{\(\) => void load\(true\)\}/);
  // 08: saving a site edit must not implicitly enable the node switch.
  assert.doesNotMatch(rpSection, /enabled: true, engine: selectedEngine, sites: nextSites/);
  assert.match(rpSection, /saveConfig\(\{ \.\.\.config, engine: selectedEngine, sites: nextSites \}/);
  // 08: save feedback distinguishes failed / unsupported delivery.
  assert.match(rpSection, /saved_failed/);
  assert.match(rpSection, /saved_unsupported/);
  // Round-4: polling only considers live sites, and protection reports failed delivery.
  assert.match(rpSection, /config\.sites\.some\(/);
  assert.match(protectionSection, /firewall\.protection\.saved_failed/);
  // 06: both tabs refetch when they become visible.
  assert.match(rpSection, /activatedRef/);
  assert.match(protectionSection, /activatedRef/);
});

test("site protection state distinguishes off, disabled, failed, missing, pending runtime, observe and active", () => {
  const site = (over: Record<string, unknown>) => ({
    id: "s1", enabled: true, domain: "app.example.com", upstream: "127.0.0.1:80",
    listen_port: 443, redirect_http: true, deploy_mode: "direct" as const, cert_mode: "reuse" as const, protect: true, ...over,
  });
  const view = (
    protection?: {
      enabled?: boolean;
      runtime_ready?: boolean;
      runtime_enabled?: boolean;
      delivery_status?: string;
      delivery_error?: string;
      revision?: number;
      applied_revision?: number;
      policies?: Record<string, { enabled: boolean; mode: "observe" | "enforce" }>;
    },
    configEnabled = true,
  ) => ({
    uuid: "u", name: "n",
    config: { revision: 1, enabled: configEnabled, engine: "caddy" as const, sites: [] },
    protection,
  });
  const ready = {
    enabled: true,
    runtime_ready: true,
    runtime_enabled: true,
    delivery_status: "applied",
    revision: 2,
    applied_revision: 2,
    policies: { s1: { enabled: true, mode: "enforce" as const } },
  };
  assert.equal(siteProtectionState(view(ready), site({})), "active");
  assert.equal(siteProtectionState(view(ready), site({ deploy_mode: "proxy" })), "observe");
  assert.equal(siteProtectionState(view({ ...ready, policies: { s1: { enabled: true, mode: "observe" } } }), site({})), "observe");
  assert.equal(siteProtectionState(view({ ...ready, policies: {} }), site({})), "missing");
  assert.equal(siteProtectionState(view({ ...ready, policies: undefined }), site({})), "missing");
  assert.equal(siteProtectionState(view({ ...ready, policies: { s1: { enabled: false, mode: "enforce" } } }), site({})), "disabled");
  assert.equal(siteProtectionState(view({ ...ready, enabled: false }), site({})), "disabled");
  assert.equal(siteProtectionState(view(ready, false), site({})), "disabled");
  assert.equal(siteProtectionState(view(ready), site({ enabled: false })), "disabled");
  assert.equal(siteProtectionState(view({ ...ready, delivery_status: "failed", delivery_error: "boom" }), site({})), "failed");
  assert.equal(siteProtectionState(view({ ...ready, delivery_status: "unsupported" }), site({})), "failed");
  assert.equal(siteProtectionState(view({ ...ready, runtime_ready: false }), site({})), "pending_runtime");
  assert.equal(siteProtectionState(view({ ...ready, runtime_enabled: false }), site({})), "pending_runtime");
  assert.equal(siteProtectionState(view({ ...ready, delivery_status: "sent" }), site({})), "pending_runtime");
  assert.equal(siteProtectionState(view({ ...ready, applied_revision: 1 }), site({})), "pending_runtime");
  assert.equal(siteProtectionState(view(), site({})), "pending_runtime");
  assert.equal(siteProtectionState(view(ready), site({ protect: false })), "off");
  assert.equal(siteProtectionState(null, site({})), "pending_runtime");
});
