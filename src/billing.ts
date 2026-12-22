import { Actor } from 'apify';

export interface BillingOptions {
  /** Override charging in unit tests or custom runtimes. */
  chargeFn?: (eventName: string) => Promise<void>;
}

/**
 * Safely charges an Apify Pay-Per-Event (`tool-request`) event.
 * - Charges only when running on Apify (`APIFY_IS_AT_HOME=1`) or when a custom `chargeFn` is injected.
 * - Can be disabled explicitly with `APIFY_PAY_PER_EVENT_ENABLED=false`.
 */
export async function chargeToolRequest(eventName = 'tool-request', options?: BillingOptions): Promise<boolean> {
  if (options?.chargeFn) {
    await options.chargeFn(eventName);
    return true;
  }

  const ppeEnabled = process.env.APIFY_PAY_PER_EVENT_ENABLED !== 'false';
  const isAtHome = process.env.APIFY_IS_AT_HOME === '1' || process.env.APIFY_IS_AT_HOME === 'true';

  if (!ppeEnabled || !isAtHome) {
    return false;
  }

  await Actor.charge({ eventName });
  return true;
}
