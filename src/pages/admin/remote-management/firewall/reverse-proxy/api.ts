import type { ReverseProxyConfig, ReverseProxyEngine, ReverseProxyView } from "./types";

const views = new Map<string, ReverseProxyView>();
const inflight = new Map<string, Promise<ReverseProxyView | null>>();

async function readPayload(response: Response) {
  return response.json().catch(() => ({}));
}

export async function fetchReverseProxyView(uuid: string, signal?: AbortSignal): Promise<ReverseProxyView> {
  const response = await fetch(`/api/admin/reverse-proxy/${encodeURIComponent(uuid)}`, {
    credentials: "same-origin",
    signal,
  });
  const payload = await readPayload(response);
  if (!response.ok) throw new Error(payload?.message || `HTTP ${response.status}`);
  return (payload?.data ?? payload) as ReverseProxyView;
}

export async function postReverseProxy(
  uuid: string,
  path: string,
  method: string,
  body: Record<string, unknown>,
): Promise<ReverseProxyView> {
  const response = await fetch(`/api/admin/reverse-proxy/${encodeURIComponent(uuid)}${path}`, {
    method,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ uuid, ...body }),
  });
  const payload = await readPayload(response);
  if (!response.ok) throw new Error(payload?.message || `HTTP ${response.status}`);
  return (payload?.data ?? payload) as ReverseProxyView;
}

export function saveReverseProxyConfig(
  uuid: string,
  grant: string,
  pageID: string,
  config: ReverseProxyConfig,
): Promise<ReverseProxyView> {
  return postReverseProxy(uuid, "", "PUT", { grant, page_id: pageID, config });
}

export function installReverseProxyEngine(
  uuid: string,
  grant: string,
  pageID: string,
  engine: ReverseProxyEngine,
): Promise<ReverseProxyView> {
  return postReverseProxy(uuid, "/install", "POST", { grant, page_id: pageID, engine });
}

export function getReverseProxyViewSnapshot(uuid: string): ReverseProxyView | null {
  return views.get(uuid) ?? null;
}

export function rememberReverseProxyView(uuid: string, view: ReverseProxyView | null | undefined) {
  if (!uuid || !view) return;
  views.set(uuid, view);
}

function loadReverseProxyView(uuid: string): Promise<ReverseProxyView | null> {
  const existing = inflight.get(uuid);
  if (existing) return existing;
  const request = fetchReverseProxyView(uuid)
    .then((data) => {
      views.set(uuid, data);
      return data;
    })
    .catch(() => null)
    .finally(() => {
      inflight.delete(uuid);
    });
  inflight.set(uuid, request);
  return request;
}

export function prefetchReverseProxyView(uuid: string) {
  if (!uuid) return Promise.resolve(null);
  const cached = views.get(uuid);
  if (cached) return Promise.resolve(cached);
  return loadReverseProxyView(uuid);
}

export async function resolveReverseProxyView(uuid: string, signal?: AbortSignal): Promise<ReverseProxyView> {
  const cached = views.get(uuid);
  if (cached) return cached;
  const data = await loadReverseProxyView(uuid);
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  if (data) return data;
  return fetchReverseProxyView(uuid, signal);
}
