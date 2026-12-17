import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { userFacingError } from '../../lib/userFacingError';

export type FinancialAccount = {
  id: string; nickname: string | null; status: string;
  cash: number | null; inboundPending: number | null; outboundPending: number | null;
  aba: { bankName: string | null; holder: string | null; routingNumber: string | null; accountNumber: string | null; last4: string | null } | null;
  networks: string[];
};
export type StripeStatus =
  | { configured: false }
  | {
    configured: true; checkedAt: string;
    account: { id: string; name: string | null; email: string | null; chargesEnabled: boolean; payoutsEnabled: boolean };
    payments: { available: number; pending: number };
    financialAccounts: FinancialAccount[];
    treasuryError: string | null;
  };
export type TreasuryTransaction = { id: string; amount: number; description: string; flowType: string | null; status: string; created: number };
export type IssuingCard = {
  id: string; last4: string; brand: string; type: string; status: 'active' | 'inactive' | 'canceled'; cardholder: string | null;
  expMonth: number; expYear: number; limits: { amount: number; interval: string }[];
};
export type CardTransaction = { id: string; card: string; amount: number; merchant: string; category: string; created: number; type: string };
export type StripeInvoice = {
  id: string; number: string | null; customer: string | null; email: string | null; description: string;
  amountDue: number; amountPaid: number; total: number; status: string; dueDate: number | null; created: number; url: string | null;
};
export type StripePayment = {
  id: string; amount: number; refunded: number; status: string; paid: boolean; created: number; description: string;
  name: string | null; email: string | null; purpose: 'donation' | 'event' | 'sale' | 'invoice' | 'other'; receiptUrl: string | null;
};

type Responses = {
  status: StripeStatus;
  transactions: { transactions: TreasuryTransaction[] };
  cards: { cards: IssuingCard[]; transactions: CardTransaction[] };
  invoices: { invoices: StripeInvoice[] };
  payments: { payments: StripePayment[] };
  card_status: { status: string };
  invoice_create: { id: string };
  invoice_send: { status: string; url: string | null };
  reimbursement_pay: { id: string; status: string; recorded: boolean };
};

// The finance-stripe function writes its own plain-language errors; show those, but nothing that looks like internals.
async function readFunctionError(error: unknown) {
  const context = error && typeof error === 'object' && 'context' in error ? (error as { context: unknown }).context : null;
  if (context instanceof Response) {
    const payload = await context.clone().json().catch(() => null) as { error?: unknown } | null;
    if (typeof payload?.error === 'string' && !/[{}<>]|https?:\/\//.test(payload.error)) return payload.error;
  }
  return userFacingError(error, 'Stripe couldn’t be reached. Try again in a moment.');
}

export async function callStripe<A extends keyof Responses>(action: A, body: Record<string, unknown> = {}): Promise<Responses[A]> {
  let reply: { data: unknown; error: unknown };
  try {
    reply = await supabase.functions.invoke('finance-stripe', { body: { ...body, action } });
  } catch {
    throw new Error('Flown couldn’t reach Stripe. Check your connection and try again.');
  }
  const { data, error } = reply;
  if (error) throw new Error(await readFunctionError(error));
  return data as Responses[A];
}

/** Database rule errors (P0001) are written for people; show them as written. */
export const recordError = (error: unknown, fallback: string) => {
  if (error && typeof error === 'object' && 'code' in error && (error as { code?: string }).code === 'P0001' && 'message' in error) return String((error as { message: unknown }).message);
  return userFacingError(error, fallback);
};

export type Loaded<T> = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; data: T };
export function useStripe<A extends 'status' | 'transactions' | 'cards' | 'invoices' | 'payments'>(action: A, enabled = true) {
  const [result, setResult] = useState<Loaded<Responses[A]>>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setResult({ state: 'loading' });
    callStripe(action).then((data) => { if (active) setResult({ state: 'ready', data }); },
      (error: Error) => { if (active) setResult({ state: 'error', message: error.message }); });
    return () => { active = false; };
  }, [action, attempt, enabled]);
  return { result, reload: useCallback(() => setAttempt((value) => value + 1), []) };
}

export const usd = (cents: number | null | undefined) => typeof cents === 'number'
  ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100) : '—';
export const stripeDate = (seconds: number | null | undefined) => typeof seconds === 'number'
  ? new Date(seconds * 1000).toLocaleDateString('en-US', { dateStyle: 'medium' }) : '—';
export const isoDate = (value: string | null | undefined) => value
  ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value).toLocaleDateString('en-US', { dateStyle: 'medium' }) : '—';

/** Parses "12.50" or "$1,200" into cents; null when it isn't a positive amount. */
export function parseCents(value: string) {
  const cleaned = value.replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const cents = Math.round(Number(cleaned) * 100);
  return cents > 0 && Number.isSafeInteger(cents) ? cents : null;
}

export const validRoutingNumber = (value: string) => /^\d{9}$/.test(value)
  && [...value].reduce((sum, digit, index) => sum + Number(digit) * [3, 7, 1][index % 3], 0) % 10 === 0;

const safeName = (name: string) => name.normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').slice(-80) || 'file';

export async function uploadFinanceFile(userId: string, area: 'receipts' | 'documents' | 'checks', file: File) {
  if (file.size > 25 * 1024 * 1024) throw new Error('Choose a file under 25 MB.');
  const path = `${userId}/${area}/${crypto.randomUUID()}-${safeName(file.name)}`;
  const { error } = await supabase.storage.from('finance-files').upload(path, file, { contentType: file.type || 'application/octet-stream' });
  if (error) throw new Error(userFacingError(error, 'The file couldn’t be uploaded. Use a PDF, image, CSV or Office file under 25 MB.'));
  return path;
}

export async function openFinanceFile(path: string, download?: string) {
  const { data, error } = await supabase.storage.from('finance-files').createSignedUrl(path, 300, download ? { download } : undefined);
  if (error || !data) throw new Error(userFacingError(error, 'The file couldn’t be opened.'));
  window.open(data.signedUrl, '_blank', 'noopener');
}
