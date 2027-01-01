import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { AppDialogContent, Dialog } from "@/components/admin/ui";
import { ADMIN_LIST_ACTION_SX, ADMIN_LIST_OUTLINE_SX } from "@/components/admin/adminListLayout";
import {
  formatShortDate,
  matchingCertOptions,
  normalizeDomainInput,
  validateReverseProxyDomain,
  validateReverseProxyPort,
  validateReverseProxyUpstream,
} from "./model";
import type {
  NodeCertOption,
  ProtectionGroupOption,
  ReverseProxyCertMode,
  ReverseProxyDeployMode,
  ReverseProxySite,
  RootCertOption,
} from "./types";

type Props = {
  open: boolean;
  site: ReverseProxySite;
  isNew: boolean;
  busy: boolean;
  disabled: boolean;
  existingDomains: string[];
  rootCerts: RootCertOption[];
  nodeCerts: NodeCertOption[];
  groups: ProtectionGroupOption[];
  cfTokenConfigured: boolean;
  acmeEmailConfigured: boolean;
  onCancel: () => void;
  onSave: (site: ReverseProxySite) => void;
};

export default function SiteEditorDialog({
  open,
  site,
  isNew,
  busy,
  disabled,
  existingDomains,
  rootCerts,
  nodeCerts,
  groups,
  cfTokenConfigured,
  acmeEmailConfigured,
  onCancel,
  onSave,
}: Props) {
  const { t } = useTranslation();
  const text = (key: string) => t(`firewall.reverse_proxy.${key}`);
  const [form, setForm] = useState<ReverseProxySite>(site);
  const [portText, setPortText] = useState(String(site.listen_port || 443));

  const domain = normalizeDomainInput(form.domain);
  const domainValid = validateReverseProxyDomain(form.domain);
  const domainDup = existingDomains.includes(domain) && domain !== normalizeDomainInput(site.domain);
  const upstreamValid = validateReverseProxyUpstream(form.upstream);
  const portNum = Number(portText.trim());
  const portValid = /^\d+$/.test(portText.trim()) && validateReverseProxyPort(portNum);
  const certOptions = useMemo(
    () => matchingCertOptions(form.domain, rootCerts, nodeCerts),
    [form.domain, rootCerts, nodeCerts],
  );
  const certSelectedValid = form.cert_mode !== "reuse" || (Boolean(form.cert_id) && certOptions.some((c) => c.id === form.cert_id));
  const issuerReady = cfTokenConfigured && acmeEmailConfigured;
  const issueValid = form.cert_mode !== "issue" || issuerReady;
  const canSave = !disabled && !busy && domainValid && !domainDup && upstreamValid && portValid && certSelectedValid && issueValid;

  const setCertMode = (next: ReverseProxyCertMode) => {
    setForm((prev) => ({
      ...prev,
      cert_mode: next,
      cert_id: next === "reuse" ? (certOptions[0]?.id ?? "") : "",
    }));
  };

  return (
    <Dialog.Root mobileSheet open={open} onOpenChange={(next: boolean) => { if (!next && !busy) onCancel(); }}>
      <AppDialogContent title={text(isNew ? "create_site" : "edit_site")} maxWidth="520px">
        <Stack
          component="form"
          spacing={2}
          sx={{ mt: 2 }}
          onSubmit={(event) => {
            event.preventDefault();
            if (!canSave) return;
            onSave({
              ...form,
              domain,
              upstream: form.upstream.trim(),
              listen_port: portNum,
              redirect_http: portNum === 443 ? form.redirect_http : false,
              cert_id: form.cert_mode === "reuse" ? form.cert_id : undefined,
            });
          }}
        >
          <TextField
            size="small"
            fullWidth
            label={text("domain")}
            placeholder="app.example.com"
            value={form.domain}
            disabled={disabled}
            error={Boolean(form.domain) && (!domainValid || domainDup)}
            helperText={domainDup ? text("domain_duplicate") : form.domain && !domainValid ? text("domain_invalid") : ""}
            onChange={(e) => setForm((prev) => ({ ...prev, domain: e.target.value }))}
          />
          <TextField
            size="small"
            fullWidth
            label={text("upstream")}
            placeholder="127.0.0.1:8080"
            value={form.upstream}
            disabled={disabled}
            error={Boolean(form.upstream) && !upstreamValid}
            helperText={form.upstream && !upstreamValid ? text("upstream_invalid") : text("upstream_help")}
            onChange={(e) => setForm((prev) => ({ ...prev, upstream: e.target.value }))}
          />
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
            <TextField
              size="small"
              fullWidth
              label={text("listen_port")}
              value={portText}
              disabled={disabled}
              error={Boolean(portText) && !portValid}
              onChange={(e) => setPortText(e.target.value)}
            />
            <TextField
              size="small"
              select
              fullWidth
              label={text("deploy_mode")}
              value={form.deploy_mode}
              disabled={disabled}
              onChange={(e) => setForm((prev) => ({ ...prev, deploy_mode: e.target.value as ReverseProxyDeployMode }))}
            >
              <MenuItem value="direct">{text("deploy_direct")}</MenuItem>
              <MenuItem value="proxy">{text("deploy_proxy")}</MenuItem>
            </TextField>
          </Stack>
          {portNum === 443 ? (
            <FormControlLabel
              control={
                <Switch
                  checked={form.redirect_http}
                  disabled={disabled}
                  onChange={(_, checked) => setForm((prev) => ({ ...prev, redirect_http: checked }))}
                />
              }
              label={<Typography variant="body2">{text("redirect_http")}</Typography>}
            />
          ) : null}
          {form.deploy_mode === "proxy" ? (
            <Alert severity="info">{text("proxy_observe_hint")}</Alert>
          ) : null}
          <TextField
            size="small"
            select
            fullWidth
            label={text("cert_mode")}
            value={form.cert_mode}
            disabled={disabled}
            onChange={(e) => setCertMode(e.target.value as ReverseProxyCertMode)}
          >
            <MenuItem value="reuse">{text("cert_reuse")}</MenuItem>
            <MenuItem value="issue">{text("cert_issue")}</MenuItem>
          </TextField>
          {form.cert_mode === "reuse" ? (
            <TextField
              size="small"
              select
              fullWidth
              label={text("select_cert")}
              value={certOptions.some((c) => c.id === form.cert_id) ? form.cert_id ?? "" : ""}
              disabled={disabled}
              error={Boolean(domain) && certOptions.length === 0}
              helperText={certOptions.length === 0 ? text("no_matching_cert") : ""}
              onChange={(e) => setForm((prev) => ({ ...prev, cert_id: e.target.value }))}
            >
              {certOptions.map((item) => (
                <MenuItem key={item.id} value={item.id}>
                  {item.label} · {text(item.kind === "root" ? "cert_kind_root" : "cert_kind_node")} ({formatShortDate(item.notAfter)})
                </MenuItem>
              ))}
            </TextField>
          ) : !issuerReady ? (
            <Alert severity="warning">{text("cf_issuer_missing")}</Alert>
          ) : (
            <Typography variant="caption" color="text.secondary">{text("cert_issue_hint")}</Typography>
          )}
          <FormControlLabel
            control={
              <Switch
                checked={form.protect}
                disabled={disabled}
                onChange={(_, checked) => setForm((prev) => ({ ...prev, protect: checked }))}
              />
            }
            label={<Typography variant="body2">{text("join_protection")}</Typography>}
          />
          {form.protect && groups.length > 0 ? (
            <TextField
              size="small"
              select
              fullWidth
              label={text("protection_group")}
              value={form.protection_group_id ?? ""}
              disabled={disabled}
              onChange={(e) => setForm((prev) => ({ ...prev, protection_group_id: e.target.value }))}
            >
              <MenuItem value="">{text("local_only")}</MenuItem>
              {groups.map((g) => (
                <MenuItem key={g.id} value={g.id}>{g.name}</MenuItem>
              ))}
            </TextField>
          ) : null}
          <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end", pt: 1 }}>
            <Button disabled={busy} sx={ADMIN_LIST_OUTLINE_SX} onClick={onCancel}>{t("common.cancel")}</Button>
            <Button type="submit" variant="contained" disabled={!canSave} sx={ADMIN_LIST_ACTION_SX}>{t("common.save")}</Button>
          </Stack>
        </Stack>
      </AppDialogContent>
    </Dialog.Root>
  );
}
