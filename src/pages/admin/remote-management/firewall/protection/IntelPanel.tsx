import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { SettingCard } from "@/components/admin/SettingCard";
import { Callout } from "@/components/admin/ui";
import { ADMIN_LIST_ACTION_SX, ADMIN_LIST_OUTLINE_SX } from "@/components/admin/adminListLayout";
import { RefreshCw, Shield } from "@/components/admin/muiIcons";
import { formatProtectionDateTime } from "./model";
import type { ProtectionBackoffConfig, ProtectionConfig, ProtectionIntelConfig, ProtectionIntelStatus } from "./types";

type Props = {
  config: ProtectionConfig & {
    intel: ProtectionIntelConfig;
    ipv6_prefix_64: boolean;
    backoff: ProtectionBackoffConfig;
  };
  intelStatus?: ProtectionIntelStatus | null;
  ready: boolean;
  disabled: boolean;
  busy: boolean;
  onSave: (patch: Partial<ProtectionConfig>) => void;
  onSync: () => void;
};

const fieldGrid = {
  display: "grid",
  gridTemplateColumns: { xs: "1fr", sm: "repeat(3, minmax(0, 1fr))" },
  gap: 1.5,
  width: "100%",
} as const;

const metricGrid = {
  display: "grid",
  gridTemplateColumns: { xs: "1fr 1fr", sm: "repeat(4, minmax(0, 1fr))" },
  gap: 1.5,
  width: "100%",
} as const;

const CUSTOM_FEED_PLACEHOLDER = "https://example.com/blocklist.txt";
const COMMIT_URL_PLACEHOLDER = "https://api.github.com/repos/owner/repo/commits?path=list.txt&per_page=1";

export default function IntelPanel({ config, intelStatus, ready, disabled, busy, onSave, onSync }: Props) {
  const { t } = useTranslation();
  const text = (key: string) => t(`firewall.protection.${key}`);

  const [intelEnabled, setIntelEnabled] = useState(config.intel.enabled);
  const [sourceURL, setSourceURL] = useState(config.intel.source_url ?? "");
  const [commitURL, setCommitURL] = useState(config.intel.commit_url ?? "");
  const [intervalHours, setIntervalHours] = useState(String(config.intel.sync_interval_hours || 6));

  const [prefix64, setPrefix64] = useState(config.ipv6_prefix_64);
  const [backoffEnabled, setBackoffEnabled] = useState(config.backoff.enabled);
  const [multiplier, setMultiplier] = useState(String(config.backoff.multiplier || 2));
  const [maxDurationSec, setMaxDurationSec] = useState(String(config.backoff.max_duration_sec || 86400));
  const [windowHours, setWindowHours] = useState(String(config.backoff.window_hours || 24));

  useEffect(() => {
    setIntelEnabled(config.intel.enabled);
    setSourceURL(config.intel.source_url ?? "");
    setCommitURL(config.intel.commit_url ?? "");
    setIntervalHours(String(config.intel.sync_interval_hours || 6));
  }, [config.intel.enabled, config.intel.source_url, config.intel.commit_url, config.intel.sync_interval_hours]);

  useEffect(() => {
    setPrefix64(config.ipv6_prefix_64);
    setBackoffEnabled(config.backoff.enabled);
    setMultiplier(String(config.backoff.multiplier || 2));
    setMaxDurationSec(String(config.backoff.max_duration_sec || 86400));
    setWindowHours(String(config.backoff.window_hours || 24));
  }, [config.ipv6_prefix_64, config.backoff.enabled, config.backoff.multiplier, config.backoff.max_duration_sec, config.backoff.window_hours]);

  const parsedInterval = Number(intervalHours);
  const intelIntervalValid = Number.isInteger(parsedInterval) && parsedInterval >= 1 && parsedInterval <= 168;
  const trimmedSource = sourceURL.trim();
  const needsCommitURL = trimmedSource.includes("{commit}");
  const showCommitURL = needsCommitURL || commitURL.trim() !== "";
  const commitURLValid = !needsCommitURL || commitURL.trim() !== "";
  const parsedMult = Number(multiplier);
  const parsedMax = Number(maxDurationSec);
  const parsedWin = Number(windowHours);
  const backoffValid = !backoffEnabled || (
    Number.isInteger(parsedMult) && parsedMult >= 2 && parsedMult <= 10 &&
    Number.isInteger(parsedMax) && parsedMax >= 60 && parsedMax <= 2592000 &&
    Number.isInteger(parsedWin) && parsedWin >= 1 && parsedWin <= 720
  );

  const chipColor = intelStatus?.last_error ? "error" : intelStatus?.active ? "success" : "default";
  const chipLabel = intelStatus?.last_error ? text("intel_error") : intelStatus?.active ? text("intel_active") : text("intel_inactive");
  const canSync = !disabled && !busy && ready && config.enabled && config.intel.enabled;

  return <Stack spacing={2} sx={{ minWidth: 0 }}>
    <SettingCard title={text("intel_title")} description={text("intel_desc")}>
      <Stack spacing={2} sx={{ width: "100%" }}>
        <Stack direction="row" spacing={1.5} useFlexGap sx={{ width: "100%", flexWrap: "wrap", alignItems: "center" }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
            <Switch
              checked={intelEnabled}
              disabled={disabled}
              slotProps={{ input: { "aria-label": text("intel_enabled") } }}
              onChange={(_, checked) => setIntelEnabled(checked)}
            />
            <Typography variant="body2">{text("intel_enabled")}</Typography>
          </Stack>
          <Chip size="small" color={chipColor} icon={<Shield size={14} />} label={chipLabel} />
          <Box sx={{ flex: 1 }} />
          <Button
            variant="outlined"
            startIcon={<RefreshCw size={16} />}
            disabled={!canSync}
            sx={ADMIN_LIST_OUTLINE_SX}
            onClick={onSync}
          >
            {text("intel_sync_now")}
          </Button>
        </Stack>

        <Box sx={metricGrid}>
          <Box>
            <Typography variant="caption" color="text.secondary">{text("intel_ipv4_count")}</Typography>
            <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
              {(intelStatus?.ipv4_count ?? 0).toLocaleString()}
            </Typography>
          </Box>
          <Box>
            <Typography variant="caption" color="text.secondary">{text("intel_ipv6_count")}</Typography>
            <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
              {(intelStatus?.ipv6_count ?? 0).toLocaleString()}
            </Typography>
          </Box>
          <Box>
            <Typography variant="caption" color="text.secondary">{text("intel_last_sync")}</Typography>
            <Typography variant="body2" sx={{ fontVariantNumeric: "tabular-nums" }}>
              {formatProtectionDateTime(intelStatus?.last_sync_at) || "—"}
            </Typography>
          </Box>
          <Box>
            <Typography variant="caption" color="text.secondary">{text("intel_commit")}</Typography>
            <Typography variant="body2" sx={{ fontFamily: "monospace", fontSize: 13 }}>
              {intelStatus?.source_commit ? intelStatus.source_commit.slice(0, 10) : "—"}
            </Typography>
          </Box>
        </Box>

        {intelStatus?.last_error ? <Callout.Root color="red" role="alert"><Callout.Text>{intelStatus.last_error}</Callout.Text></Callout.Root> : null}

        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "minmax(0, 1fr) 160px" }, gap: 1.5, width: "100%" }}>
          <TextField
            size="small"
            fullWidth
            label={text("intel_source_url")}
            value={sourceURL}
            disabled={disabled}
            placeholder={CUSTOM_FEED_PLACEHOLDER}
            helperText={text("intel_source_help")}
            onChange={(event) => setSourceURL(event.target.value)}
          />
          <TextField
            size="small"
            fullWidth
            label={text("intel_interval_hours")}
            value={intervalHours}
            disabled={disabled}
            error={!intelIntervalValid}
            helperText="1–168"
            slotProps={{ htmlInput: { inputMode: "numeric" } }}
            onChange={(event) => setIntervalHours(event.target.value)}
          />
        </Box>

        {showCommitURL ? <TextField
          size="small"
          fullWidth
          label={text("intel_commit_url")}
          value={commitURL}
          disabled={disabled}
          error={!commitURLValid}
          placeholder={COMMIT_URL_PLACEHOLDER}
          helperText={text("intel_commit_help")}
          onChange={(event) => setCommitURL(event.target.value)}
        /> : null}

        <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
          <Button
            variant="contained"
            disabled={disabled || !intelIntervalValid || !commitURLValid}
            sx={ADMIN_LIST_ACTION_SX}
            onClick={() => onSave({
              intel: {
                enabled: intelEnabled,
                source_url: trimmedSource,
                commit_url: needsCommitURL ? commitURL.trim() : "",
                sync_interval_hours: parsedInterval,
              },
            })}
          >
            {text("intel_save")}
          </Button>
        </Stack>
      </Stack>
    </SettingCard>

    <SettingCard title={text("enhance_title")} description={text("enhance_desc")}>
      <Stack spacing={2} sx={{ width: "100%" }}>
        <Stack spacing={0.5}>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
            <Switch
              checked={prefix64}
              disabled={disabled}
              slotProps={{ input: { "aria-label": text("ipv6_prefix_64") } }}
              onChange={(_, checked) => setPrefix64(checked)}
            />
            <Typography variant="body2">{text("ipv6_prefix_64")}</Typography>
          </Stack>
          <Typography variant="caption" color="text.secondary" sx={{ pl: 6 }}>
            {text("ipv6_prefix_64_help")}
          </Typography>
        </Stack>

        <Stack spacing={1.5}>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
            <Switch
              checked={backoffEnabled}
              disabled={disabled}
              slotProps={{ input: { "aria-label": text("backoff_enabled") } }}
              onChange={(_, checked) => setBackoffEnabled(checked)}
            />
            <Typography variant="body2">{text("backoff_enabled")}</Typography>
          </Stack>
          {backoffEnabled ? <Box sx={fieldGrid}>
            <TextField
              size="small"
              fullWidth
              label={text("backoff_multiplier")}
              value={multiplier}
              disabled={disabled}
              error={!(Number.isInteger(parsedMult) && parsedMult >= 2 && parsedMult <= 10)}
              helperText="2–10"
              slotProps={{ htmlInput: { inputMode: "numeric" } }}
              onChange={(event) => setMultiplier(event.target.value)}
            />
            <TextField
              size="small"
              fullWidth
              label={text("backoff_max_sec")}
              value={maxDurationSec}
              disabled={disabled}
              error={!(Number.isInteger(parsedMax) && parsedMax >= 60 && parsedMax <= 2592000)}
              helperText="60–2592000"
              slotProps={{ htmlInput: { inputMode: "numeric" } }}
              onChange={(event) => setMaxDurationSec(event.target.value)}
            />
            <TextField
              size="small"
              fullWidth
              label={text("backoff_window_hours")}
              value={windowHours}
              disabled={disabled}
              error={!(Number.isInteger(parsedWin) && parsedWin >= 1 && parsedWin <= 720)}
              helperText="1–720"
              slotProps={{ htmlInput: { inputMode: "numeric" } }}
              onChange={(event) => setWindowHours(event.target.value)}
            />
          </Box> : null}
          <Typography variant="caption" color="text.secondary" sx={{ pl: 6 }}>
            {text("backoff_help")}
          </Typography>
        </Stack>

        <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
          <Button
            variant="contained"
            disabled={disabled || !backoffValid}
            sx={ADMIN_LIST_ACTION_SX}
            onClick={() => onSave({
              ipv6_prefix_64: prefix64,
              backoff: {
                enabled: backoffEnabled,
                multiplier: Number.isInteger(parsedMult) ? parsedMult : 2,
                max_duration_sec: Number.isInteger(parsedMax) ? parsedMax : 86400,
                window_hours: Number.isInteger(parsedWin) ? parsedWin : 24,
              },
            })}
          >
            {text("enhance_save")}
          </Button>
        </Stack>
      </Stack>
    </SettingCard>
  </Stack>;
}
