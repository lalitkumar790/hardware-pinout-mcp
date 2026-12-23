import { AsyncLocalStorage } from 'node:async_hooks';
import { Actor } from 'apify';

interface RequestBillingContext {
  requestId?: string;
}

const requestContextStorage = new AsyncLocalStorage<RequestBillingContext>();

export interface BillingOptions {
  /** Optional Apify multi-tenant Server Actor request ID (from `X-Actor-Request-ID`). */
  requestId?: string;
  /** Override charging in unit tests or custom runtimes. */
  chargeFn?: (eventName: string, requestId?: string) => Promise<void>;
}

/**
 * Safely extracts the first non-empty trimmed value from an incoming HTTP header
 * (`string | string[] | undefined`).
 */
export function extractActorRequestId(headerValue: string | string[] | undefined): string | undefined {
  if (typeof headerValue === 'string') {
    const trimmed = headerValue.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (Array.isArray(headerValue)) {
    for (const value of headerValue) {
      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed.length > 0) return trimmed;
      }
    }
  }
  return undefined;
}

/**
 * Runs an async callback with the incoming `X-Actor-Request-ID` stored in
 * AsyncLocalStorage so nested MCP tool handlers can always access it.
 */
export function runWithRequestId<T>(requestId: string | undefined, fn: () => T): T {
  return requestContextStorage.run({ requestId }, fn);
}

/**
 * Safely charges an Apify Pay-Per-Event (`tool-request`) event.
 * - Propagates `requestId` (from explicit options or AsyncLocalStorage) for
 *   multi-tenant Standby / Server Actor runs.
 * - Charges only when running on Apify (`APIFY_IS_AT_HOME=1`) or when a custom `chargeFn` is injected.
 * - Can be disabled explicitly with `APIFY_PAY_PER_EVENT_ENABLED=false`.
 */
export async function chargeToolRequest(eventName = 'tool-request', options?: BillingOptions): Promise<boolean> {
  const requestId = options?.requestId ?? requestContextStorage.getStore()?.requestId;

  if (options?.chargeFn) {
    if (requestId) {
      await options.chargeFn(eventName, requestId);
    } else {
      await options.chargeFn(eventName);
    }
    return true;
  }

  const ppeEnabled = process.env.APIFY_PAY_PER_EVENT_ENABLED !== 'false';
  const isAtHome = process.env.APIFY_IS_AT_HOME === '1' || process.env.APIFY_IS_AT_HOME === 'true';

  if (!ppeEnabled || !isAtHome) {
    return false;
  }

  await Actor.charge({
    eventName,
    count: 1,
    ...(requestId ? { requestId } : {}),
  });
  return true;
}
