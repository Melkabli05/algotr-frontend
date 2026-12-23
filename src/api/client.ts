import createFetchClient, { type Middleware } from "openapi-fetch";
import createClient from "openapi-react-query";
import type { paths } from "./schema";

export interface HttpErrorMeta {
  status?: number;
  code?: string;
}

/**
 * In-memory bearer token for authenticated backend deployments.
 * Never persisted to localStorage or sessionStorage.
 */
let authToken: string | null = null;
const authListeners = new Set<(unauthorized: boolean) => void>();

export function setAuthToken(token: string | null): void {
  authToken = token?.trim() ? token.trim() : null;
  if (authToken) {
    for (const listener of authListeners) listener(false);
  }
}

export function getAuthToken(): string | null {
  return authToken;
}

export function onAuthState(listener: (unauthorized: boolean) => void): () => void {
  authListeners.add(listener);
  return () => authListeners.delete(listener);
}

const NON_RETRYABLE_STATUSES = new Set([400, 401, 403, 404, 405, 409, 422]);

export function errorStatus(error: unknown): number | undefined {
  if (error && typeof error === "object" && "status" in error) {
    const status = (error as { status: unknown }).status;
    if (typeof status === "number") return status;
  }
  return undefined;
}

/**
 * Smart TanStack Query retry policy:
 * Never retry 4xx client, auth, or validation errors; retry transient 5xx/network errors once.
 */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (failureCount >= 1) return false;
  const status = errorStatus(error);
  if (status !== undefined && NON_RETRYABLE_STATUSES.has(status)) return false;
  return true;
}

const apiMiddleware: Middleware = {
  async onRequest({ request }) {
    if (authToken && !request.headers.has("Authorization")) {
      request.headers.set("Authorization", `Bearer ${authToken}`);
    }
    return request;
  },
  async onResponse({ response }) {
    if (response.status === 401) {
      for (const listener of authListeners) listener(true);
    }
    if (!response.ok) {
      const contentType = response.headers.get("content-type") ?? "";
      if (contentType.includes("application/json")) {
        try {
          const body = (await response.clone().json()) as Record<string, unknown>;
          if (body && typeof body === "object" && !("status" in body)) {
            return new Response(JSON.stringify({ ...body, status: response.status }), {
              status: response.status,
              statusText: response.statusText,
              headers: response.headers,
            });
          }
        } catch {
          // Leave non-JSON or unreadable response untouched.
        }
      }
    }
    return response;
  },
};

export const fetchClient = createFetchClient<paths>({ baseUrl: window.location.origin });
fetchClient.use(apiMiddleware);

export const api = createClient(fetchClient);

export function detail(error: unknown): string {
  if (error && typeof error === "object" && "detail" in error) {
    const found = (error as { detail: unknown }).detail;
    if (typeof found === "string") return found;
    if (Array.isArray(found))
      return found.map((item) => String(item.msg ?? item).replace(/^Value error, /, "")).join("; ");
  }
  if (typeof error === "string" && error.trim()) return error.trim();
  if (error instanceof Error) return error.message;
  return "The API is not answering";
}
