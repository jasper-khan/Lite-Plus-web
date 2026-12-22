import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  captureRotatedRemoteGrant,
  clearStoredRemoteGrant,
  createRemoteSessionLease,
  isRemoteGrantLive,
  loadStoredRemoteGrant,
  localizeRemoteError,
  saveStoredRemoteGrant,
  setRemoteTerminalInputEnabled,
} from "../src/utils/remoteSession.ts";

test("rotated grant on session errors is captured without treating it as invalid", () => {
  assert.equal(captureRotatedRemoteGrant(null), null);
  assert.equal(captureRotatedRemoteGrant({ message: "remote grant is invalid" }), null);
  assert.deepEqual(
    captureRotatedRemoteGrant({
      status: "error",
      message: "远程会话数量已满，请关闭不用的终端后重试",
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
    localizeRemoteError("远程会话数量已满，请关闭不用的终端后重试", (key) => key),
    "terminal.session.errors.too_many_sessions",
  );
});

test("releases each of three consecutive remote sessions exactly once", () => {
  const released: string[] = [];
  for (const id of ["session-1", "session-2", "session-3"]) {
    const lease = createRemoteSessionLease(id, (sessionID) => released.push(sessionID));
    lease.release();
    lease.release();
  }
  assert.deepEqual(released, ["session-1", "session-2", "session-3"]);
});

test("keeps independent terminal page leases isolated", () => {
  const released: string[] = [];
  const leases = Array.from({ length: 32 }, (_, index) =>
    createRemoteSessionLease(`page-${index}`, (sessionID) => released.push(sessionID)),
  );

  leases[7].release();
  leases[7].release();
  assert.deepEqual(released, ["page-7"]);

  leases.forEach((lease) => lease.release());
  assert.equal(released.length, 32);
  assert.equal(new Set(released).size, 32);
});

test("localizes known server and agent remote errors", () => {
  const cases: Array<[string | undefined, string]> = [
    [undefined, "远程连接失败"],
    ["Remote control is disabled on this agent", "此 Agent 已关闭远程控制"],
    ["Remote session authorization failed", "远程会话验证失败，请重新连接"],
    ["Client is offline", "客户端当前离线"],
    ["Remote session not found", "远程会话不存在或已失效"],
    ["Failed to create secure remote session", "无法创建安全的远程会话"],
    ["client is being deleted", "客户端正在删除，暂时无法建立远程连接"],
    ["administrator password is incorrect", "管理员密码不正确"],
    ["administrator password is required", "请输入管理员密码"],
    ["No clients connected", "所选节点均未连接"],
    ["Command cannot be empty", "命令不能为空"],
    ["Command is too long", "命令过长"],
    ["clients is required", "请选择至少一个节点"],
  ];

  for (const [input, expected] of cases) {
    assert.equal(localizeRemoteError(input), expected);
  }
});

test("uses the caller translator for remote errors", () => {
  const t = (key: string) =>
    key === "terminal.session.errors.client_offline" ? "offline-en" : key;
  assert.equal(localizeRemoteError("Client is offline", t), "offline-en");
  assert.equal(
    localizeRemoteError("No clients connected", (key) =>
      key === "exec.errors.noClientsConnected" ? "所选节点均未连接" : key,
    ),
    "所选节点均未连接",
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

test("remote terminal stdin toggle handles null safely", () => {
  const terminal = { options: { disableStdin: false } };
  setRemoteTerminalInputEnabled(terminal, false);
  assert.equal(terminal.options.disableStdin, true);
  setRemoteTerminalInputEnabled(terminal, true);
  assert.equal(terminal.options.disableStdin, false);
  setRemoteTerminalInputEnabled(null, true);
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
