import type { Payment } from '../../lib/prisma.js';
import type { PaymentProvider, VerifiedPayment } from './provider.js';

/**
 * Simulated provider for development and tests only (config refuses it in production).
 *
 * There is no card form: the customer presses "Simulate a successful payment" or "Simulate a declined payment". That
 * choice is stored on the Payment row as if it were the provider's own record, and `status()` reads it back, so the
 * order goes through exactly the same server-side verification path a real provider will use.
 */
export type DemoOutcome = 'succeed' | 'decline';

type DemoData = { outcome?: DemoOutcome; at?: string; /** Tests only: pretend the provider charged a different amount. */ amountCents?: number };

const dataOf = (p: Payment): DemoData => (p.providerData && typeof p.providerData === 'object' && !Array.isArray(p.providerData) ? (p.providerData as DemoData) : {});

export const demoProvider: PaymentProvider = {
  name: 'demo',
  testMode: true,
  supportsRefunds: true,
  // A test button on KRAMA's own page: nothing can be paid once the payment is cancelled.
  payableAfterCancel: false,

  async create(input) {
    return { providerRef: `demo_${input.paymentId}`, instructions: { type: 'demo' }, providerData: {}, method: 'demo' };
  },

  async status(payment): Promise<VerifiedPayment> {
    const data = dataOf(payment);
    if (data.outcome === 'succeed') {
      return {
        state: 'succeeded',
        eventId: `demo:${payment.id}:succeeded`,
        amountCents: data.amountCents ?? payment.amountCents,
        currency: payment.currency,
        paidAt: data.at ? new Date(data.at) : new Date(),
        method: 'demo',
        brand: 'Test payment',
        last4: null,
      };
    }
    if (data.outcome === 'decline') return { state: 'failed', eventId: `demo:${payment.id}:declined`, code: 'DECLINED', message: 'The test payment was declined.' };
    return { state: 'pending' };
  },

  async refund(payment) {
    return { reference: `demo_refund_${payment.id}` };
  },
};

/** Provider-side record of what the customer chose (what a real provider would store on its end). */
export const demoData = (outcome: DemoOutcome, amountCents?: number) => ({ outcome, at: new Date().toISOString(), ...(amountCents !== undefined ? { amountCents } : {}) });
