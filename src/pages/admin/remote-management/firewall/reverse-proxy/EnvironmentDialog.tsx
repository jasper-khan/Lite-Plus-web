import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import SettingsSheetDialog from "@/components/admin/SettingsSheetDialog";
import { ADMIN_LIST_ACTION_SX, ADMIN_LIST_OUTLINE_SX } from "@/components/admin/adminListLayout";
import { CheckCircle2, Server } from "@/components/admin/muiIcons";
import type { ReverseProxyEngine, ReverseProxyEngineInfo, ReverseProxyView } from "./types";

type Props = {
  open: boolean;
  view: ReverseProxyView;
  selectedEngine: ReverseProxyEngine;
  busy: boolean;
  loading: boolean;
  readOnly: boolean;
  onClose: () => void;
  onPrecheck: () => void;
  onInstall: (engine: ReverseProxyEngine) => void;
};

export default function EnvironmentDialog({
  open,
  view,
  selectedEngine,
  busy,
  loading,
  readOnly,
  onClose,
  onPrecheck,
  onInstall,
}: Props) {
  const { t } = useTranslation();
  const text = (key: string, options?: Record<string, unknown>) =>
    t(`firewall.reverse_proxy.${key}`, options);
  const cap = view.capability;
  const agentOld = view.unavailable === "agent_old";
  const available = Boolean(view.linux) && !agentOld;
  const canInstall = Boolean(available && cap?.privileged && cap?.package_manager);

  const renderCard = (engine: ReverseProxyEngine, info?: ReverseProxyEngineInfo) => {
    const label = engine === "caddy" ? "Caddy" : "Nginx";
    const installed = Boolean(info?.installed);
    const active = Boolean(info?.active);
    const selected = selectedEngine === engine;
    return (
      <Box
        key={engine}
        sx={{
          p: 1.5,
          border: 1,
          borderColor: selected ? "primary.main" : "divider",
          borderRadius: "8px",
          minWidth: 0,
          bgcolor: "action.hover",
          display: "flex",
          flexDirection: "column",
          gap: 1,
        }}
      >
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", justifyContent: "space-between" }}>
          <Typography sx={{ fontSize: 16, fontWeight: 600 }}>{label}</Typography>
          <Chip
            size="small"
            color={installed ? "success" : "default"}
            variant={installed ? "filled" : "outlined"}
            label={installed ? text("engine_installed") : text("engine_missing")}
          />
        </Stack>
        <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: "anywhere" }}>
          {installed ? `${info?.version || info?.bin_path || "—"}` : text("install_on_demand_hint")}
        </Typography>
        {installed ? (
          <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", color: "success.main", mt: "auto" }}>
            <CheckCircle2 size={15} />
            <Typography variant="caption">
              {active ? text("service_running") : text("service_stopped")} · {text("reuse_existing")}
            </Typography>
          </Stack>
        ) : (
          <Button
            size="small"
            variant={selected ? "contained" : "outlined"}
            disabled={busy || readOnly || !canInstall}
            sx={selected ? { ...ADMIN_LIST_ACTION_SX, mt: "auto" } : { ...ADMIN_LIST_OUTLINE_SX, mt: "auto" }}
            onClick={() => onInstall(engine)}
          >
            {text("install_engine", { engine: label })}
          </Button>
        )}
      </Box>
    );
  };

  return (
    <SettingsSheetDialog
      open={open}
      onClose={onClose}
      title={text("environment_title")}
      maxWidth={640}
      scrollContent
      actions={
        <Box sx={{ display: "flex", width: "100%", gap: 1, flexWrap: "wrap" }}>
          <Button onClick={onClose} sx={{ ...ADMIN_LIST_OUTLINE_SX, mr: { sm: "auto" } }}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="outlined"
            disabled={busy || loading || readOnly || !available}
            sx={ADMIN_LIST_OUTLINE_SX}
            onClick={onPrecheck}
          >
            {text("precheck")}
          </Button>
        </Box>
      }
    >
      <Stack spacing={2} sx={{ minWidth: 0, pb: 2, overflowWrap: "anywhere" }}>
        <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: "center", flexWrap: "wrap" }}>
          <Box sx={{ display: "flex", color: "text.secondary" }}><Server size={18} /></Box>
          <Typography variant="body2" sx={{ fontWeight: 600, flex: 1, minWidth: 0 }}>{view.name}</Typography>
          {cap?.package_manager ? <Chip size="small" variant="outlined" label={cap.package_manager} /> : null}
        </Stack>

        {agentOld || !view.linux ? (
          <Alert severity="warning">{text(agentOld ? "need_agent" : "linux_only")}</Alert>
        ) : !cap ? (
          <Alert severity="info">{text("precheck_first")}</Alert>
        ) : null}

        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))" }, gap: 1.5 }}>
          {renderCard("caddy", cap?.caddy)}
          {renderCard("nginx", cap?.nginx)}
        </Box>

        {cap?.ports?.length ? (
          <Stack spacing={0.75}>
            <Typography variant="subtitle2">{text("ports_title")}</Typography>
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
              {cap.ports.map((p) => (
                <Chip
                  key={p.port}
                  size="small"
                  variant="outlined"
                  color={p.in_use ? "warning" : "success"}
                  label={p.in_use ? `${p.port}: ${p.process || text("port_in_use")}` : `${p.port}: ${text("port_free")}`}
                />
              ))}
            </Stack>
          </Stack>
        ) : null}

        {cap?.missing?.length ? (
          <Alert severity="warning">{cap.missing.join("；")}</Alert>
        ) : null}
        {cap?.manual_hints?.length ? (
          <Alert severity="info">
            <Stack spacing={0.5}>
              {cap.manual_hints.map((hint, idx) => (
                <Typography key={idx} variant="body2">{hint}</Typography>
              ))}
            </Stack>
          </Alert>
        ) : null}
      </Stack>
    </SettingsSheetDialog>
  );
}
