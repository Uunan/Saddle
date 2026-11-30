import type { RunResultPayload } from './protocol';

export interface BridgeHealthResult {
  ok: boolean;
  cwd?: string;
  pid?: number;
  error?: string;
}

export interface BridgeMessagePayload {
  type: 'SADDLE_BRIDGE_REQUEST';
  baseUrl: string;
  path: '/health' | '/exec';
  method: 'GET' | 'POST';
  token: string;
  body?: unknown;
}

export interface BridgeMessageResponse {
  ok: boolean;
  status?: number;
  data?: unknown;
  error?: string;
}

export function normalizeBridgeUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'http:') {
    throw new Error('Bridge URL must use http://');
  }
  if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
    throw new Error('Bridge URL must target 127.0.0.1 or localhost only.');
  }
  return `${parsed.protocol}//${parsed.host}`;
}

async function sendBridgeRequest(payload: BridgeMessagePayload): Promise<BridgeMessageResponse> {
  const baseUrl = normalizeBridgeUrl(payload.baseUrl);
  if (!baseUrl) {
    return { ok: false, error: 'Bridge URL is empty.' };
  }
  if (!payload.token.trim()) {
    return { ok: false, error: 'Bridge token is required.' };
  }

  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    return new Promise<BridgeMessageResponse>((resolve) => {
      chrome.runtime.sendMessage({ ...payload, baseUrl }, (resp: BridgeMessageResponse | undefined) => {
        const lastErr = chrome.runtime.lastError;
        if (lastErr) {
          resolve({ ok: false, error: lastErr.message });
          return;
        }
        resolve(resp ?? { ok: false, error: 'No response from extension background worker.' });
      });
    });
  }

  // Fallback for direct Node/Vitest or non-extension environments
  try {
    const res = await fetch(`${baseUrl}${payload.path}`, {
      method: payload.method,
      headers: {
        Authorization: `Bearer ${payload.token}`,
        ...(payload.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: payload.body ? JSON.stringify(payload.body) : undefined,
    });
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: typeof data?.error === 'string' ? data.error : `HTTP ${res.status}`,
      };
    }
    return { ok: true, status: res.status, data };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function checkBridgeHealth(
  baseUrl: string,
  token: string,
): Promise<BridgeHealthResult> {
  try {
    const resp = await sendBridgeRequest({
      type: 'SADDLE_BRIDGE_REQUEST',
      baseUrl,
      path: '/health',
      method: 'GET',
      token,
    });
    if (!resp.ok) {
      return { ok: false, error: resp.error ?? 'Connection failed' };
    }
    const data = resp.data as { ok?: boolean; cwd?: string; pid?: number } | undefined;
    if (!data?.ok) {
      return { ok: false, error: 'Invalid bridge health response' };
    }
    return { ok: true, cwd: data.cwd, pid: data.pid };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function execBridgeCommand(
  baseUrl: string,
  token: string,
  cmd: string,
  timeoutMs = 60_000,
): Promise<RunResultPayload> {
  const resp = await sendBridgeRequest({
    type: 'SADDLE_BRIDGE_REQUEST',
    baseUrl,
    path: '/exec',
    method: 'POST',
    token,
    body: { cmd, timeoutMs },
  });
  if (!resp.ok) {
    throw new Error(resp.error ?? 'Bridge command execution failed.');
  }
  const data = resp.data as { ok?: boolean; result?: RunResultPayload; error?: string } | undefined;
  if (!data?.ok || !data.result) {
    throw new Error(data?.error ?? 'Malformed bridge execution response.');
  }
  return data.result;
}
