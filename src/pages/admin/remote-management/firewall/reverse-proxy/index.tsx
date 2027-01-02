import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import MuiButton from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import MuiSwitch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { toast } from "sonner";
import { AdminListFiltersBar, AdminListSearch, AdminListShell } from "@/components/admin/AdminListShell";
import { AdminMobileCardStack, AdminMobileListCard } from "@/components/admin/AdminMobileListCard";
import { AdminPagination, useAdminPagination } from "@/components/admin/AdminPagination";
import { SettingCard } from "@/components/admin/SettingCard";
import SettingsPageSkeleton from "@/components/admin/SettingsPageSkeleton";
import { AppDialogContent, Callout, Dialog } from "@/components/admin/ui";
import { ADMIN_LIST_ACTION_SX, ADMIN_LIST_OUTLINE_SX } from "@/components/admin/adminListLayout";
import { Globe, Plus, RefreshCw } from "@/components/admin/muiIcons";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useIsMobile } from "@/hooks/use-mobile";
import { createRandomId } from "@/utils/randomId";
import { localizeRemoteError } from "@/utils/remoteSession";
import {
  fetchReverseProxyView,
  getReverseProxyViewSnapshot,
  installReverseProxyEngine,
  postReverseProxy,
  rememberReverseProxyView,
  resolveReverseProxyView,
  saveReverseProxyConfig,
} from "./api";
import EnvironmentDialog from "./EnvironmentDialog";
import {
  siteProtectionState,
  engineInstalled,
  formatShortDate,
  normalizeReverseProxyConfig,
  siteRuntimeStatus,
} from "./model";
import SiteEditorDialog from "./SiteEditorDialog";
import type { ReverseProxyConfig, ReverseProxyEngine, ReverseProxySite, ReverseProxyView } from "./types";

type Props = {
  uuid: string;
  active: boolean;
  readOnly: boolean;
  busy: boolean;
  setBusy: (next: boolean) => void;
  pageID: string;
  rememberGrant: (grant?: string, expiresAt?: string) => void;
  queueAuth: (run: (grant: string) => Promise<void>) => Promise<void>;
  onOpenProtection: () => void;
};

function emptySite(): ReverseProxySite {
  return {
    id: createRandomId().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 12) || "site1",
    enabled: true,
    domain: "",
    upstream: "",
    listen_port: 443,
    redirect_http: true,
    deploy_mode: "direct",
    cert_mode: "reuse",
    cert_id: "",
    protect: true,
    protection_group_id: "",
  };
}

export default function ReverseProxySection({
  uuid,
  active,
  readOnly,
  busy,
  setBusy,
  pageID,
  rememberGrant,
  queueAuth,
  onOpenProtection,
}: Props) {
  const { t } = useTranslation();
  const mobile = useIsMobile();
  const [view, setView] = useState<ReverseProxyView | null>(() => getReverseProxyViewSnapshot(uuid));
  const [loading, setLoading] = useState(() => !getReverseProxyViewSnapshot(uuid));
  const [loadError, setLoadError] = useState("");
  const request = useRef<AbortController | null>(null);
  const [query, setQuery] = useState("");
  const [engineChoice, setEngineChoice] = useState<ReverseProxyEngine>("caddy");
  const [envOpen, setEnvOpen] = useState(false);
  const [editor, setEditor] = useState<{ site: ReverseProxySite; isNew: boolean } | null>(null);
  const [removing, setRemoving] = useState<ReverseProxySite | null>(null);
  const text = (key: string, options?: Record<string, unknown>) =>
    t(`firewall.reverse_proxy.${key}`, options);

  const applyView = useCallback((data: ReverseProxyView) => {
    request.current?.abort();
    setLoading(false);
    setLoadError("");
    if (data.next_grant) rememberGrant(data.next_grant, data.expires_at);
    rememberReverseProxyView(uuid, data);
    setView(data);
    if (data.config?.engine === "caddy" || data.config?.engine === "nginx") {
      setEngineChoice(data.config.engine);
    }
  }, [rememberGrant, uuid]);

  const load = useCallback(async (background = false) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(!background);
    if (!background) setLoadError("");
    try {
      const data = background
        ? await fetchReverseProxyView(uuid, controller.signal)
        : await resolveReverseProxyView(uuid, controller.signal);
      if (!controller.signal.aborted) {
        rememberReverseProxyView(uuid, data);
        setView(data);
        setLoadError("");
        if (data.config?.engine === "caddy" || data.config?.engine === "nginx") {
          setEngineChoice(data.config.engine);
        }
      }
    } catch (err) {
      if (!controller.signal.aborted) setLoadError(String((err as Error).message || err));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [uuid]);

  useEffect(() => {
    void load(Boolean(getReverseProxyViewSnapshot(uuid)));
    return () => request.current?.abort();
  }, [load, uuid]);

  // 06: refetch when the tab becomes visible so cross-tab changes show up.
  const activatedRef = useRef(false);
  useEffect(() => {
    if (active && !activatedRef.current) void load(true);
    activatedRef.current = active;
  }, [active, load]);

  const config = useMemo(() => normalizeReverseProxyConfig(view?.config), [view?.config]);
  const hasWaiting = Boolean(
    view?.delivery_status === "sent" ||
    view?.delivery_status === "queued" ||
    config.sites.some((s) => siteRuntimeStatus(view, s).status === "waiting_cert"),
  );
  useEffect(() => {
    if (!active || !hasWaiting) return;
    const tick = () => {
      if (document.visibilityState === "visible" && !busy) void load(true);
    };
    const timer = window.setInterval(tick, 5000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [active, hasWaiting, busy, load]);

  const selectedEngine: ReverseProxyEngine = config.engine || engineChoice;
  const agentOld = view?.unavailable === "agent_old";
  const linux = Boolean(view?.linux);
  const locked = readOnly || busy || loading || !view?.supported || agentOld || !linux;
  const cap = view?.capability;
  const selectedInstalled = engineInstalled(cap, selectedEngine);

  const runGranted = async (task: (grant: string) => Promise<ReverseProxyView>, done?: () => void) => {
    await queueAuth(async (grant) => {
      setBusy(true);
      request.current?.abort();
      setLoading(false);
      try {
        applyView(await task(grant));
        done?.();
      } finally {
        setBusy(false);
      }
    });
  };

  const runPrecheck = async (): Promise<ReverseProxyView | null> => {
    setBusy(true);
    request.current?.abort();
    setLoading(false);
    try {
      const data = await postReverseProxy(uuid, "/precheck", "POST", {});
      applyView(data);
      return data;
    } catch (err) {
      toast.error(localizeRemoteError(String((err as Error).message || err), t));
      return null;
    } finally {
      setBusy(false);
    }
  };

  // Detect on demand: reuse immediately if already installed, prompt install only if missing.
  const ensureEngineReady = async (engine: ReverseProxyEngine): Promise<boolean> => {
    let current = view;
    if (!current?.capability) {
      current = await runPrecheck();
      if (!current) return false;
    }
    if (engineInstalled(current.capability, engine)) return true;
    setEnvOpen(true);
    toast.message(text("install_needed", { engine: engine === "caddy" ? "Caddy" : "Nginx" }));
    return false;
  };

  const saveConfig = (next: ReverseProxyConfig, done?: () => void) => {
    void runGranted(async (grant) => {
      const data = await saveReverseProxyConfig(uuid, grant, pageID, {
        ...next,
        engine: next.engine || selectedEngine,
      });
      const status = data.delivery_status ?? "";
      if (status === "failed") {
        toast.error(text("saved_failed", { error: data.delivery_error || "" }));
      } else if (status === "unsupported") {
        toast.error(text("saved_unsupported"));
      } else if (data.protection?.delivery_status === "failed") {
        toast.error(text("saved_failed", { error: data.protection.delivery_error || "" }));
      } else {
        toast.success(text(status === "applied" ? "saved" : "saved_pending"));
      }
      return data;
    }, done);
  };

  const handleToggleEnabled = async (enabled: boolean) => {
    if (enabled) {
      const ok = await ensureEngineReady(selectedEngine);
      if (!ok) return;
    }
    saveConfig({ ...config, enabled, engine: selectedEngine });
  };

  const handleOpenCreate = async () => {
    const ok = await ensureEngineReady(selectedEngine);
    if (!ok) return;
    setEditor({ site: emptySite(), isNew: true });
  };

  const handleInstall = (engine: ReverseProxyEngine) => {
    void runGranted(async (grant) => {
      const data = await installReverseProxyEngine(uuid, grant, pageID, engine);
      const res = data.install_result;
      if (data.install_pending) {
        toast.message(text("install_pending"));
      } else if (res?.status === "ok" && res.skipped_install) {
        toast.success(text("install_skipped", { engine: engine === "caddy" ? "Caddy" : "Nginx" }));
      } else if (res?.status === "ok") {
        toast.success(text("install_done", { engine: engine === "caddy" ? "Caddy" : "Nginx" }));
      } else {
        toast.error(res?.error || text("install_failed"));
      }
      return data;
    });
  };

  const filtered = useMemo(
    () => config.sites.filter((item) => `${item.domain} ${item.upstream} ${item.listen_port}`.toLowerCase().includes(query.trim().toLowerCase())),
    [config.sites, query],
  );
  const pager = useAdminPagination(filtered);

  const statusChip = (site: ReverseProxySite) => {
    const st = siteRuntimeStatus(view, site);
    const color = st.status === "active" ? "success" : st.status === "waiting_cert" ? "warning" : st.status === "error" ? "error" : "default";
    return <Chip size="small" color={color} label={text(`status_${st.status}`)} title={st.error || undefined} />;
  };

  const certLabel = (site: ReverseProxySite) => {
    const st = siteRuntimeStatus(view, site);
    const mode = site.cert_mode === "issue" ? text("cert_issue_short") : text("cert_reuse_short");
    return `${mode}${st.cert_not_after ? ` · ${formatShortDate(st.cert_not_after)}` : ""}`;
  };

  const protectionLabel = (site: ReverseProxySite) => {
    const state = siteProtectionState(view, site);
    return text(
      state === "off" ? "unprotected" :
      state === "active" ? "protected" :
      state === "disabled" ? "protected_disabled" :
      state === "failed" ? "protected_failed" :
      state === "missing" ? "protected_missing" :
      state === "observe" ? "protected_observe" : "protected_pending_runtime",
    );
  };

  const protectionCell = (site: ReverseProxySite) => {
    const state = siteProtectionState(view, site);
    if (state === "off") {
      return <Typography variant="caption" color="text.secondary">{text("unprotected")}</Typography>;
    }
    if (state === "active") {
      return <MuiButton size="small" onClick={onOpenProtection}>{text("protected")}</MuiButton>;
    }
    const color =
      state === "failed" ? "error" :
      state === "pending_runtime" || state === "missing" ? "warning" : "default";
    const title =
      state === "failed" ? view?.protection?.delivery_error || undefined :
      state === "observe" ? text("proxy_observe_hint") : undefined;
    return (
      <Chip
        size="small"
        color={color}
        label={protectionLabel(site)}
        title={title}
        onClick={onOpenProtection}
      />
    );
  };

  const siteSwitch = (site: ReverseProxySite) => (
    <MuiSwitch
      checked={site.enabled}
      disabled={locked}
      slotProps={{ input: { "aria-label": `${site.domain}` } }}
      onChange={(_, enabled) =>
        saveConfig({
          ...config,
          sites: config.sites.map((item) => (item.id === site.id ? { ...item, enabled } : item)),
        })
      }
    />
  );

  const siteActions = (site: ReverseProxySite) => (
    <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", justifyContent: mobile ? "flex-start" : "center" }}>
      <MuiButton size="small" disabled={locked} onClick={() => setEditor({ site, isNew: false })}>{t("common.edit")}</MuiButton>
      <MuiButton size="small" color="error" disabled={locked} onClick={() => setRemoving(site)}>{t("common.delete")}</MuiButton>
    </Stack>
  );

  if (!view && loading) return <SettingsPageSkeleton inline />;
  if (!view) {
    return (
      <Callout.Root color="red" role="alert">
        <Stack spacing={1}>
          <Callout.Text>{localizeRemoteError(loadError, t)}</Callout.Text>
          <MuiButton onClick={() => void load(true)}>{t("firewall.refresh")}</MuiButton>
        </Stack>
      </Callout.Root>
    );
  }

  return (
    <Stack spacing={2} useFlexGap sx={{ minWidth: 0 }} aria-busy={active && (busy || loading) ? true : undefined}>
      {loadError ? (
        <Callout.Root color="red" role="alert">
          <Callout.Text>{localizeRemoteError(loadError, t)}</Callout.Text>
          <MuiButton onClick={() => void load(true)}>{t("firewall.refresh")}</MuiButton>
        </Callout.Root>
      ) : null}
      {agentOld ? <Callout.Root color="orange" role="alert"><Callout.Text>{text("need_agent")}</Callout.Text></Callout.Root> : null}
      {!linux && !agentOld ? <Callout.Root color="orange" role="status"><Callout.Text>{text("linux_only")}</Callout.Text></Callout.Root> : null}
      {view.delivery_error ? <Callout.Root color="red" role="alert"><Callout.Text>{localizeRemoteError(view.delivery_error, t)}</Callout.Text></Callout.Root> : null}

      <SettingCard>
        <Stack direction="row" spacing={1.5} useFlexGap sx={{ width: "100%", flexWrap: "wrap", alignItems: "center" }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexShrink: 0 }}>
            <MuiSwitch
              checked={config.enabled}
              disabled={locked}
              slotProps={{ input: { "aria-label": text("enabled") } }}
              onChange={(_, checked) => void handleToggleEnabled(checked)}
            />
            <Typography component="span" variant="body2">{text("enabled")}</Typography>
          </Stack>
          <TextField
            size="small"
            select
            label={text("engine")}
            value={selectedEngine}
            disabled={locked}
            sx={{ minWidth: 132 }}
            onChange={(e) => {
              const nextEngine = e.target.value as ReverseProxyEngine;
              setEngineChoice(nextEngine);
              if (config.enabled || config.sites.length > 0) {
                void (async () => {
                  const ok = await ensureEngineReady(nextEngine);
                  if (ok) saveConfig({ ...config, engine: nextEngine });
                })();
              }
            }}
          >
            <MenuItem value="caddy">Caddy</MenuItem>
            <MenuItem value="nginx">Nginx</MenuItem>
          </TextField>
          <Stack direction="row" spacing={0.75} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center" }}>
            {cap ? (
              <Chip
                size="small"
                color={selectedInstalled ? "success" : "warning"}
                label={selectedInstalled ? text("engine_installed") : text("engine_missing")}
              />
            ) : null}
            {view.delivery_status ? (
              <Chip size="small" label={t(`firewall.delivery_${view.delivery_status}`, { defaultValue: view.delivery_status })} />
            ) : null}
          </Stack>
          <MuiButton size="small" sx={{ ml: "auto", whiteSpace: "nowrap" }} disabled={agentOld || !linux} onClick={() => setEnvOpen(true)}>
            {text("check_and_install")}
          </MuiButton>
        </Stack>
      </SettingCard>

      <AdminListShell>
        <AdminListFiltersBar>
          <Stack direction="row" spacing={1} useFlexGap sx={{ width: "100%", flexWrap: "wrap", alignItems: "center" }}>
            <AdminListSearch
              value={query}
              onChange={(value) => { setQuery(value); pager.setPage(1); }}
              placeholder={text("search_sites")}
            />
            <MuiButton variant="contained" startIcon={<Plus size={16} />} disabled={locked} sx={ADMIN_LIST_ACTION_SX} onClick={() => void handleOpenCreate()}>
              {text("create_site")}
            </MuiButton>
            <MuiButton variant="outlined" startIcon={<RefreshCw size={16} />} disabled={busy || loading} sx={ADMIN_LIST_OUTLINE_SX} onClick={() => void load(true)}>
              {t("firewall.refresh")}
            </MuiButton>
          </Stack>
        </AdminListFiltersBar>

        {!filtered.length ? (
          <Stack spacing={1} sx={{ alignItems: "center", justifyContent: "center", py: 5, px: 2, color: "text.secondary" }}>
            <Globe size={28} />
            <Typography variant="body2">{query.trim() ? t("common.no_results") : text("empty_sites")}</Typography>
          </Stack>
        ) : mobile ? (
          <AdminMobileCardStack>
            {pager.pageItems.map((site) => (
              <AdminMobileListCard
                key={site.id}
                title={`${site.domain}${site.listen_port && site.listen_port !== 443 ? `:${site.listen_port}` : ""}`}
                headerExtra={siteSwitch(site)}
                cells={[
                  [text("upstream"), site.upstream],
                  [text("deploy_mode"), text(site.deploy_mode === "proxy" ? "deploy_proxy" : "deploy_direct")],
                  [text("cert"), certLabel(site)],
                  [text("protection"), protectionLabel(site)],
                  [text("run_status"), statusChip(site)],
                ]}
                actions={siteActions(site)}
              />
            ))}
          </AdminMobileCardStack>
        ) : (
          <Table container={false} className="admin-responsive-table min-w-[760px]">
            <TableHeader>
              <TableRow>
                {[t("firewall.enabled"), text("domain"), text("upstream"), text("cert"), text("protection"), text("run_status")].map((label) => (
                  <TableHead key={label}>{label}</TableHead>
                ))}
                <TableHead style={{ textAlign: "center" }}>{t("common.action")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pager.pageItems.map((site) => (
                <TableRow key={site.id}>
                  <TableCell>{siteSwitch(site)}</TableCell>
                  <TableCell>
                    <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", flexWrap: "wrap" }}>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {site.domain}{site.listen_port && site.listen_port !== 443 ? `:${site.listen_port}` : ""}
                      </Typography>
                      <Chip size="small" variant="outlined" label={text(site.deploy_mode === "proxy" ? "deploy_proxy" : "deploy_direct")} />
                    </Stack>
                  </TableCell>
                  <TableCell>{site.upstream}</TableCell>
                  <TableCell>{certLabel(site)}</TableCell>
                  <TableCell>
                    {protectionCell(site)}
                  </TableCell>
                  <TableCell>{statusChip(site)}</TableCell>
                  <TableCell>{siteActions(site)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <AdminPagination
          page={pager.page}
          total={filtered.length}
          pageSize={pager.pageSize}
          onPageChange={pager.setPage}
          onPageSizeChange={pager.setPageSize}
          showSummary={false}
          showWhenEmpty
        />
      </AdminListShell>

      <EnvironmentDialog
        open={envOpen}
        view={view}
        selectedEngine={selectedEngine}
        busy={busy}
        loading={loading}
        readOnly={readOnly}
        onClose={() => setEnvOpen(false)}
        onPrecheck={() => void runPrecheck()}
        onInstall={handleInstall}
      />

      {editor ? (
        <SiteEditorDialog
          key={editor.site.id}
          open={active}
          site={editor.site}
          isNew={editor.isNew}
          busy={busy}
          disabled={locked}
          existingDomains={config.sites.map((s) => s.domain)}
          rootCerts={view.root_certs ?? []}
          nodeCerts={view.node_certs ?? []}
          groups={view.protection_groups ?? []}
          cfTokenConfigured={Boolean(view.cf_token_configured)}
          acmeEmailConfigured={Boolean(view.acme_email_configured)}
          onCancel={() => setEditor(null)}
          onSave={(nextSite) => {
            const nextSites = editor.isNew
              ? [...config.sites, nextSite]
              : config.sites.map((s) => (s.id === editor.site.id ? nextSite : s));
            saveConfig({ ...config, engine: selectedEngine, sites: nextSites }, () => setEditor(null));
          }}
        />
      ) : null}

      <Dialog.Root mobileSheet open={removing !== null} onOpenChange={(open: boolean) => { if (!open && !busy) setRemoving(null); }}>
        <AppDialogContent title={t("common.delete")} description={text("delete_confirm", { domain: removing?.domain ?? "" })}>
          <Stack direction="row" spacing={1} sx={{ mt: 2, justifyContent: "flex-end" }}>
            <MuiButton disabled={busy} sx={ADMIN_LIST_OUTLINE_SX} onClick={() => setRemoving(null)}>{t("common.cancel")}</MuiButton>
            <MuiButton
              variant="contained"
              color="error"
              disabled={locked}
              onClick={() => {
                if (!removing) return;
                saveConfig({ ...config, sites: config.sites.filter((s) => s.id !== removing.id) }, () => setRemoving(null));
              }}
            >
              {t("common.delete")}
            </MuiButton>
          </Stack>
        </AppDialogContent>
      </Dialog.Root>
    </Stack>
  );
}
