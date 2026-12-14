export interface RazorpaySuccessResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export interface LaunchRazorpayOptions {
  keyId: string;
  orderId: string;
  amountInRupees: number;
  currency?: string;
  name?: string;
  description?: string;
  prefill?: {
    name?: string;
    email?: string;
    contact?: string;
  };
  onSuccess: (response: RazorpaySuccessResponse) => void | Promise<void>;
  onFailure?: (reason: string) => void | Promise<void>;
}

interface RazorpayWindowInstance {
  open: () => void;
  on: (event: string, handler: (resp: { error?: { description?: string; reason?: string } }) => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayWindowInstance;
  }
}

let razorpayScriptPromise: Promise<boolean> | null = null;

export function loadRazorpayCheckoutScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  if (razorpayScriptPromise) return razorpayScriptPromise;

  razorpayScriptPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.Razorpay)), { once: true });
      existing.addEventListener('error', () => resolve(false), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });

  return razorpayScriptPromise;
}

export async function openRazorpayCheckout(options: LaunchRazorpayOptions): Promise<void> {
  const loaded = await loadRazorpayCheckoutScript();
  if (!loaded || !window.Razorpay) {
    throw new Error('Could not load Razorpay Checkout SDK. Check internet connectivity and try again.');
  }

  let settled = false;
  const instance = new window.Razorpay({
    key: options.keyId,
    amount: Math.round(options.amountInRupees * 100),
    currency: options.currency || 'INR',
    name: options.name || 'SWAYYSL Marketplace',
    description: options.description || 'SWAYYSL Verified Delivery Payment',
    order_id: options.orderId,
    prefill: options.prefill || {},
    theme: { color: '#EA580C' },
    handler: async (resp: RazorpaySuccessResponse) => {
      settled = true;
      await options.onSuccess(resp);
    },
    modal: {
      ondismiss: async () => {
        if (!settled && options.onFailure) {
          await options.onFailure('Razorpay checkout dismissed by user');
        }
      },
    },
  });

  instance.on('payment.failed', async (resp) => {
    settled = true;
    const msg =
      resp?.error?.description || resp?.error?.reason || 'Razorpay payment transaction failed';
    if (options.onFailure) {
      await options.onFailure(msg);
    }
  });

  instance.open();
}
