const remoteErrorKeys: Record<string, string> = {
  "Client is offline": "firewall.errors.client_offline",
  "Administrator session is required": "firewall.errors.admin_required",
  "client is being deleted": "firewall.errors.client_deleting",
  "Agent 版本过旧，请升级": "firewall.errors.agent_too_old",
  "远程事件队列已满，请稍后重试": "firewall.errors.queue_full",
  "remote grant is required": "firewall.errors.grant_required",
  "remote grant is invalid": "firewall.errors.grant_required",
  "remote grant has expired": "firewall.errors.grant_required",
  "remote grant does not match this page": "firewall.errors.grant_required",
  "remote grant does not match this login": "firewall.errors.grant_required",
  "API keys cannot authorize this action": "firewall.errors.admin_required",
  "administrator password is incorrect": "firewall.errors.password_incorrect",
  "administrator password is required": "firewall.errors.password_required",
  "2FA code is required": "firewall.errors.otp_required",
  "Invalid 2FA code": "firewall.invalid_otp",
  "SSO accounts must re-authenticate before performing this action":
    "firewall.errors.sso_reauth",
  "too many failed authorization attempts": "firewall.auth_rate_limited",
};

const fallbacks: Record<string, string> = {
  "firewall.errors.admin_required": "需要管理员登录",
  "firewall.errors.agent_too_old": "Agent 版本过旧，请升级",
  "firewall.errors.client_deleting": "客户端正在删除，暂时无法操作",
  "firewall.errors.client_offline": "客户端当前离线",
  "firewall.errors.connection_failed": "连接失败",
  "firewall.errors.grant_required": "请先完成身份验证",
  "firewall.errors.otp_required": "请输入动态口令",
  "firewall.errors.password_incorrect": "管理员密码不正确",
  "firewall.errors.password_required": "请输入管理员密码",
  "firewall.errors.queue_full": "事件队列已满，请稍后重试",
  "firewall.errors.sso_reauth": "SSO 账户需要重新验证后才能继续操作",
  "firewall.auth_rate_limited": "验证失败次数过多，请稍后再试",
  "firewall.invalid_otp": "动态口令无效，请重新输入",
};

type Translate = (key: string, options?: Record<string, unknown>) => string;

function translate(key: string, options?: Record<string, unknown>, t?: Translate) {
  const template = t ? String(t(key, options)) : (fallbacks[key] ?? key);
  if (t) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_, name) => String(options?.[name] ?? ""));
}

const maxRemoteErrorLength = 240;

export function sanitizeRemoteErrorText(text: string): string {
  let output = "";
  for (let index = 0; index < text.length && output.length < maxRemoteErrorLength; index += 1) {
    const code = text.charCodeAt(index);
    if (code === 0x1b) {
      const next = text[index + 1];
      if (next === "[") {
        index += 2;
        while (index < text.length && !/[A-Za-z@]/.test(text[index] ?? "")) index += 1;
        continue;
      }
      if (next === "]") {
        index += 2;
        while (index < text.length) {
          if (text.charCodeAt(index) === 7) break;
          if (text.charCodeAt(index) === 0x1b && text[index + 1] === "\\") {
            index += 1;
            break;
          }
          index += 1;
        }
        continue;
      }
      continue;
    }
    if (code < 32 && code !== 9 && code !== 10 && code !== 13) continue;
    output += text[index] ?? "";
  }
  return output.trim();
}

export function localizeRemoteError(message?: string | null, t?: Translate): string {
  const normalized = sanitizeRemoteErrorText(message ?? "");
  if (!normalized) return translate("firewall.errors.connection_failed", undefined, t);

  const key = remoteErrorKeys[normalized];
  if (key) return translate(key, undefined, t);

  return normalized;
}

export function captureRotatedRemoteGrant(payload: unknown): {
  grant: string;
  expiresAt: number;
} | null {
  const root =
    payload && typeof payload === "object"
      ? (payload as Record<string, unknown>)
      : null;
  const nested =
    root?.data && typeof root.data === "object"
      ? (root.data as Record<string, unknown>)
      : null;
  const data = nested ?? root;
  const grant = data?.next_grant;
  if (typeof grant !== "string" || !grant.trim()) return null;
  const expiresAt = Date.parse(String(data?.grant_expires ?? data?.expires_at ?? ""));
  return {
    grant,
    expiresAt: Number.isFinite(expiresAt) ? expiresAt : 0,
  };
}

const remoteGrantStorageKey = "lite.remote-grant";

type StoredRemoteGrant = {
  grant: string;
  expiresAt: number;
  pageID: string;
};

type StoredRemoteGrants = Partial<Record<string, StoredRemoteGrant>>;

let memoryGrants: StoredRemoteGrants = {};

function webStorageSurfaces(): Storage[] {
  const surfaces: Storage[] = [];
  for (const candidate of [
    typeof localStorage === "undefined" ? null : localStorage,
    typeof sessionStorage === "undefined" ? null : sessionStorage,
  ]) {
    if (candidate) surfaces.push(candidate);
  }
  return surfaces;
}

function purgeGrantFromWebStorage() {
  for (const storage of webStorageSurfaces()) {
    try {
      storage.removeItem(remoteGrantStorageKey);
    } catch {
      // Private mode or quota: ignore.
    }
  }
}

purgeGrantFromWebStorage();

export function isRemoteGrantLive(
  grant?: string | null,
  expiresAt?: number | null,
  now = Date.now(),
) {
  return Boolean(grant && expiresAt && expiresAt > now);
}

export function loadStoredRemoteGrant(scope: string): StoredRemoteGrant | null {
  purgeGrantFromWebStorage();
  const stored = memoryGrants[scope];
  if (!stored || !isRemoteGrantLive(stored.grant, stored.expiresAt)) {
    if (stored) delete memoryGrants[scope];
    return null;
  }
  return stored;
}

export function saveStoredRemoteGrant(
  scope: string,
  grant: string,
  expiresAt: number,
  pageID: string,
) {
  purgeGrantFromWebStorage();
  if (!isRemoteGrantLive(grant, expiresAt) || !pageID) {
    clearStoredRemoteGrant(scope);
    return;
  }
  memoryGrants[scope] = { grant, expiresAt, pageID };
}

export function clearStoredRemoteGrant(scope?: string) {
  purgeGrantFromWebStorage();
  if (!scope) {
    memoryGrants = {};
    return;
  }
  delete memoryGrants[scope];
}
