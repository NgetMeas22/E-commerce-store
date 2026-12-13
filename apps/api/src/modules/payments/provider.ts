import type { Payment } from '../../lib/prisma.js';

/**
 * The contract every payment provider adapter implements. KRAMA never sees card numbers: a provider either shows the
 * customer something to pay with (a KHQR code, a hosted page) or, for the demo provider, a test button.
 *
 * Only `status()` decides whether money arrived. It must ask the provider server-to-server (or verify a signed callback);
 * a browser saying "I paid" is never enough.
 */
export interface PaymentProvider {
  readonly name: string;
  /** True when no real money can move (the demo provider, a provider sandbox). Shown to staff and customers. */
  readonly testMode: boolean;
  /** Whether `refund()` can send money back through the provider. Otherwise staff refund outside KRAMA and record it. */
  readonly supportsRefunds: boolean;
  /**
   * Whether the customer can still pay after KRAMA cancels the payment (a saved KHQR stays payable until it expires).
   * Such payments are asked about once more after they expire, so late money is found and flagged for a refund.
   */
  readonly payableAfterCancel: boolean;
  /** Start a payment for an order. Called once per attempt, after the order and the Payment row exist. */
  create(input: CreatePaymentInput): Promise<CreatedPayment>;
  /**
   * The provider's authoritative answer for this payment right now. `reason` says why it is asked, so providers with a
   * request quota (Bakong) can decide whether to really call their API or answer `{ state: 'pending', unverified: true }`.
   */
  status(payment: Payment, reason?: CheckReason): Promise<VerifiedPayment>;
  /** For providers where the customer can say "I've paid": whether a check can be asked for now. */
  confirmState?(payment: Payment): ConfirmState;
  /** Send the full amount back. Only called when `supportsRefunds` is true. */
  refund(payment: Payment, reason: string): Promise<{ reference: string }>;
}

/**
 * Why a payment's status is being checked:
 * - poll: the customer's checkout page refreshing (every few seconds)
 * - confirm: the customer tapped "I've paid"
 * - cancel: the order is about to be cancelled
 * - final: the payment's time ran out; it is only closed after a definite "not paid"
 */
export type CheckReason = 'poll' | 'confirm' | 'cancel' | 'final';

export type ConfirmState = {
  /** The customer may still ask for a check (each payment has a few). */
  canConfirm: boolean;
  /** Seconds until the next "I've paid" check is allowed. */
  retryAfterSeconds: number;
  /** When the provider was last asked about this payment (ms), or null. */
  lastCheckedAt: number | null;
};

export type CreatePaymentInput = {
  paymentId: string;
  orderNumber: string;
  amountCents: number;
  currency: string;
  expiresAt: Date;
  /** Unique per attempt; pass to providers that de-duplicate requests. */
  idempotencyKey: string;
};

/** What the customer needs to pay. Plain data, safe to send to the browser. */
export type PaymentInstructions =
  | { type: 'demo' }
  /** KHQR string, the same as a PNG data URL, and the name the customer's bank app will show. */
  | { type: 'khqr'; qr: string; image: string; merchantName: string }
  | { type: 'redirect'; url: string };

export type CreatedPayment = {
  /** The provider's id for this payment (unique per provider). */
  providerRef: string;
  instructions: PaymentInstructions;
  /** Private provider state kept on the Payment row (never sent to customers). */
  providerData?: Record<string, unknown>;
  method?: string;
};

/** A verified answer from the provider. `eventId` must be stable for the same provider event, so repeats are ignored. */
export type VerifiedPayment =
  /** Not paid (yet). `unverified`: the provider wasn't actually asked (outage, request quota), so this proves nothing. */
  | { state: 'pending'; unverified?: boolean }
  | {
      state: 'succeeded';
      eventId: string;
      /** What the provider says was paid; must equal the payment's amount and currency to be accepted. */
      amountCents: number;
      currency: string;
      paidAt: Date;
      method?: string;
      brand?: string | null;
      last4?: string | null;
    }
  | { state: 'failed'; eventId: string; code: string; message: string }
  | { state: 'expired'; eventId: string };
