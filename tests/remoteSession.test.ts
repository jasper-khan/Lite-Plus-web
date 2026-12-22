import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  captureRotatedRemoteGrant,
  clearStoredRemoteGrant,
  isRemoteGrantLive,
  loadStoredRemoteGrant,
  localizeRemoteError,
  saveStoredRemoteGrant,
} from "../src/utils/remoteSession.ts";

test("rotated grant on session errors is captured without treating it as invalid", () => {
  assert.equal(captureRotatedRemoteGrant(null), null);
  assert.equal(captureRotatedRemoteGrant({ message: "remote grant is invalid" }), null);
  assert.deepEqual(
    captureRotatedRemoteGrant({
      status: "error",
      message: "远程事件队列已满，请稍后重试",
      data: {
        next_grant: "rotated-grant",
        grant_expires: "2026-09-16T12:00:00.000Z",
      },
    }),
    {
      grant: "rotated-grant",
      expiresAt: Date.parse("2026-09-16T12:00:00.000Z"),
    },
  );
  assert.equal(
    localizeRemoteError("远程事件队列已满，请稍后重试", (key) => key),
    "firewall.errors.queue_full",
  );
});

test("localizes known server and agent errors", () => {
  const cases: Array<[string | undefined, string]> = [
    [undefined, "连接失败"],
    ["Client is offline", "客户端当前离线"],
    ["Administrator session is required", "需要管理员登录"],
    ["API keys cannot authorize this action", "需要管理员登录"],
    ["client is being deleted", "客户端正在删除，暂时无法操作"],
    ["administrator password is incorrect", "管理员密码不正确"],
    ["administrator password is required", "请输入管理员密码"],
    ["SSO accounts must re-authenticate before performing this action", "SSO 账户需要重新验证后才能继续操作"],
    ["too many failed authorization attempts", "验证失败次数过多，请稍后再试"],
    ["Invalid 2FA code", "动态口令无效，请重新输入"],
    ["2FA code is required", "请输入动态口令"],
    ["remote grant is required", "请先完成身份验证"],
    ["Agent 版本过旧，请升级", "Agent 版本过旧，请升级"],
  ];

  for (const [input, expected] of cases) {
    assert.equal(localizeRemoteError(input), expected);
  }
});

test("uses the caller translator for errors", () => {
  const t = (key: string) =>
    key === "firewall.errors.client_offline" ? "offline-en" : key;
  assert.equal(localizeRemoteError("Client is offline", t), "offline-en");
  assert.equal(
    localizeRemoteError("remote grant has expired", (key) =>
      key === "firewall.errors.grant_required" ? "请先完成身份验证" : key,
    ),
    "请先完成身份验证",
  );
});

test("keeps unknown remote diagnostics visible", () => {
  assert.equal(localizeRemoteError("custom agent diagnostic"), "custom agent diagnostic");
});

test("strips terminal control sequences from remote error text", () => {
  assert.equal(
    localizeRemoteError("\u001b[31mClient is offline\u001b[0m"),
    "客户端当前离线",
  );
  assert.equal(
    localizeRemoteError("\u001b]52;c;QUFBQQ==\u0007hidden"),
    "hidden",
  );
});

test("login-scoped grant stays in memory and never writes web storage", () => {
  const writes: string[] = [];
  const leftover = new Map<string, string>([["lite.remote-grant", '{"remote":{"grant":"leaked","expiresAt":1}}']]);
  const fakeStorage = {
    getItem(key: string) {
      return leftover.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      writes.push(`${key}=${value}`);
    },
    removeItem(key: string) {
      leftover.delete(key);
    },
  };
  const previousLocal = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const previousSession = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: fakeStorage,
  });
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: fakeStorage,
  });
  try {
    clearStoredRemoteGrant();
    assert.equal(loadStoredRemoteGrant("remote"), null);
    saveStoredRemoteGrant("remote", "grant-live", Date.now() + 60_000, "page-a");
    assert.equal(loadStoredRemoteGrant("remote")?.grant, "grant-live");
    assert.equal(loadStoredRemoteGrant("remote")?.pageID, "page-a");
    saveStoredRemoteGrant("exec", "grant-exec", Date.now() + 60_000, "page-b");
    clearStoredRemoteGrant("remote");
    assert.equal(loadStoredRemoteGrant("remote"), null);
    assert.equal(loadStoredRemoteGrant("exec")?.grant, "grant-exec");
    saveStoredRemoteGrant("exec", "grant-old", Date.now() - 1, "page-b");
    assert.equal(loadStoredRemoteGrant("exec"), null);
    clearStoredRemoteGrant();
    assert.deepEqual(writes, []);
    assert.equal(leftover.has("lite.remote-grant"), false);
  } finally {
    if (previousLocal) Object.defineProperty(globalThis, "localStorage", previousLocal);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
    if (previousSession) Object.defineProperty(globalThis, "sessionStorage", previousSession);
    else delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
  }
});

test("auth cancel stays a text action without a hover underline", () => {
  const authPage = readFileSync("src/components/admin/shell/AuthStandAlonePage.tsx", "utf8");
  assert.match(authPage, /authCancelButtonSx/);
  assert.match(authPage, /textDecoration: "none"/);
  assert.doesNotMatch(authPage, /textDecoration: "underline"/);
});

test("remote grant helper never writes localStorage or sessionStorage", () => {
  const source = readFileSync("src/utils/remoteSession.ts", "utf8");
  assert.doesNotMatch(source, /localStorage\.setItem/);
  assert.doesNotMatch(source, /sessionStorage\.setItem/);
  assert.match(source, /storage\.removeItem\(remoteGrantStorageKey\)/);
});

test("remote grant live check treats missing and expired grants as dead", () => {
  assert.equal(isRemoteGrantLive("grant", Date.now() + 60_000), true);
  assert.equal(isRemoteGrantLive("grant", Date.now() - 1), false);
  assert.equal(isRemoteGrantLive("grant", 0), false);
  assert.equal(isRemoteGrantLive("", Date.now() + 60_000), false);
  assert.equal(isRemoteGrantLive("", 0), false);
});
