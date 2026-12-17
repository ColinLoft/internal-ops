import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { serveWithCors } from '../_shared/cors.ts';

// Finance's only connection to Stripe. The secret key stays here; the browser sees results only for people
// with Finance access, and anything that moves money or sends to a customer needs Finance manager access.

const env = (key: string) => Deno.env.get(key) || '';
const respond = (value: unknown, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
const fail = (message: string, status = 400) => respond({ error: message }, status);

class StripeError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

type Params = Record<string, string | number | boolean | undefined>;
async function stripe(path: string, { method = 'GET', params = {}, idempotency }: { method?: 'GET' | 'POST'; params?: Params; idempotency?: string } = {}) {
  const key = env('STRIPE_SECRET_KEY');
  if (!key) throw new StripeError('Stripe isn’t connected yet. Add STRIPE_SECRET_KEY to the Supabase Edge Function secrets.', 503);
  const body = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) if (value !== undefined) body.append(name, String(value));
  const url = new URL(`https://api.stripe.com/v1/${path}`);
  if (method === 'GET') body.forEach((value, name) => url.searchParams.append(name, value));
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      ...(method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      ...(idempotency ? { 'Idempotency-Key': idempotency } : {}),
    },
    body: method === 'POST' ? body : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = response.status === 401 ? 'Stripe rejected the API key. Check STRIPE_SECRET_KEY.'
      : response.status === 403 ? 'The Stripe key doesn’t have permission for this. Check the restricted key’s permissions.'
      : data?.error?.message || `Stripe returned ${response.status}.`;
    throw new StripeError(message, response.status === 401 || response.status === 403 || response.status >= 500 ? 502 : 400);
  }
  return data;
}

// deno-lint-ignore no-explicit-any
type Obj = Record<string, any>;
const list = async (path: string, params: Params = {}) => ((await stripe(path, { params })).data ?? []) as Obj[];
const usd = (value: Obj | undefined, key: string) => typeof value?.[key]?.usd === 'number' ? value[key].usd : null;

async function financialAccounts() {
  let accounts: Obj[];
  try {
    accounts = await list('treasury/financial_accounts', { limit: 10 });
  } catch (error) {
    if (error instanceof StripeError && error.status === 400) return { accounts: [], error: error.message };
    throw error;
  }
  const preferred = env('STRIPE_FINANCIAL_ACCOUNT');
  const open = accounts.filter((account) => account.status === 'open' && (!preferred || account.id === preferred));
  const detailed = await Promise.all(open.map((account) =>
    stripe(`treasury/financial_accounts/${account.id}`, { params: { 'expand[]': 'financial_addresses.aba.account_number' } })));
  return {
    accounts: detailed.map((account: Obj) => {
      const aba = (account.financial_addresses ?? []).find((address: Obj) => address.type === 'aba')?.aba ?? null;
      return {
        id: account.id,
        nickname: account.nickname ?? null,
        status: account.status,
        cash: usd(account.balance, 'cash'),
        inboundPending: usd(account.balance, 'inbound_pending'),
        outboundPending: usd(account.balance, 'outbound_pending'),
        aba: aba && {
          bankName: aba.bank_name ?? null,
          holder: aba.account_holder_name ?? null,
          routingNumber: aba.routing_number ?? null,
          accountNumber: aba.account_number ?? null,
          last4: aba.account_number_last4 ?? null,
        },
        networks: [...new Set((account.financial_addresses ?? []).flatMap((address: Obj) => address.supported_networks ?? []))],
      };
    }),
    error: null,
  };
}

async function defaultFinancialAccount() {
  const { accounts } = await financialAccounts();
  if (!accounts.length) throw new StripeError('No open Stripe Treasury financial account was found.', 400);
  return accounts[0];
}

const purposeOf = (charge: Obj) => {
  const purpose = String(charge.metadata?.flown_purpose ?? '').toLowerCase();
  if (['donation', 'event', 'sale'].includes(purpose)) return purpose;
  return charge.invoice ? 'invoice' : 'other';
};

// ABA routing numbers carry a checksum; rejecting a typo here is kinder than a returned payment.
const validRouting = (value: string) => /^\d{9}$/.test(value)
  && [...value].reduce((sum, digit, index) => sum + Number(digit) * [3, 7, 1][index % 3], 0) % 10 === 0;

const text = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const cents = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 100_000_000 ? value : null;
const stripeId = (value: unknown, prefix: string) => typeof value === 'string' && new RegExp(`^${prefix}_[A-Za-z0-9]{6,64}$`).test(value) ? value : null;

serveWithCors(async (request) => {
  if (request.method !== 'POST') return fail('Use POST.', 405);
  const project = env('SUPABASE_URL');
  const authorization = request.headers.get('Authorization');
  if (!authorization) return fail('Sign in to continue.', 401);
  const caller = createClient(project, env('SUPABASE_ANON_KEY'), { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: { user } } = await caller.auth.getUser();
  if (!user) return fail('Sign in to continue.', 401);
  const can = async (level: 'view' | 'edit' | 'manage') => {
    const { data, error } = await caller.rpc('finance_can', { p_level: level });
    if (error) throw new Error('Finance access couldn’t be checked.');
    return data === true;
  };
  const db = createClient(project, env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
  const audit = async (entry: { action: string; target?: string; amount_cents?: number | null; stripe_id?: string | null; status: 'succeeded' | 'failed'; error?: string }) => {
    const { error } = await db.from('finance_stripe_actions').insert({ actor_id: user.id, target: '', ...entry, error: (entry.error ?? '').slice(0, 500) });
    if (error) console.error('Finance action could not be logged', error.message);
  };

  const body = await request.json().catch(() => ({})) as Obj;
  const action = String(body.action ?? '');
  const manageActions = new Set(['card_status', 'invoice_send', 'reimbursement_pay']);
  const level = manageActions.has(action) ? 'manage' : action === 'invoice_create' ? 'edit' : 'view';
  if (!await can(level)) return fail(level === 'manage' ? 'Finance manager access is required.' : 'Finance access is required.', 403);

  try {
    if (action === 'status') {
      if (!env('STRIPE_SECRET_KEY')) return respond({ configured: false });
      const [account, balance, treasury] = await Promise.all([stripe('account'), stripe('balance'), financialAccounts()]);
      const sum = (rows: Obj[] | undefined) => (rows ?? []).filter((row) => row.currency === 'usd').reduce((total, row) => total + row.amount, 0);
      return respond({
        configured: true,
        checkedAt: new Date().toISOString(),
        account: {
          id: account.id, name: account.business_profile?.name || account.settings?.dashboard?.display_name || null, email: account.email ?? null,
          chargesEnabled: !!account.charges_enabled, payoutsEnabled: !!account.payouts_enabled,
        },
        payments: { available: sum(balance.available), pending: sum(balance.pending) },
        financialAccounts: treasury.accounts,
        treasuryError: treasury.error,
      });
    }

    if (action === 'transactions') {
      const account = await defaultFinancialAccount();
      const rows = await list('treasury/transactions', { financial_account: account.id, limit: 100 });
      return respond({ transactions: rows.filter((row) => row.currency === 'usd').map((row) => ({
        id: row.id, amount: row.amount, description: row.description ?? '', flowType: row.flow_type ?? null, status: row.status, created: row.created,
      })) });
    }

    if (action === 'cards') {
      const [cards, authorizations] = await Promise.all([
        list('issuing/cards', { limit: 100, 'expand[]': 'data.cardholder' }),
        list('issuing/transactions', { limit: 50 }),
      ]);
      return respond({
        cards: cards.map((card) => ({
          id: card.id, last4: card.last4, brand: card.brand, type: card.type, status: card.status,
          cardholder: card.cardholder?.name ?? null, expMonth: card.exp_month, expYear: card.exp_year,
          limits: (card.spending_controls?.spending_limits ?? []).map((limit: Obj) => ({ amount: limit.amount, interval: limit.interval })),
        })),
        transactions: authorizations.filter((row) => row.currency === 'usd').map((row) => ({
          id: row.id, card: row.card, amount: row.amount, merchant: row.merchant_data?.name ?? '', category: row.merchant_data?.category ?? '', created: row.created, type: row.type,
        })),
      });
    }

    if (action === 'card_status') {
      const id = stripeId(body.card, 'ic');
      const status = body.status === 'inactive' ? 'inactive' : body.status === 'active' ? 'active' : null;
      if (!id || !status) return fail('Choose a card and whether to freeze or unfreeze it.');
      const kind = status === 'inactive' ? 'card_freeze' : 'card_unfreeze';
      try {
        const card = await stripe(`issuing/cards/${id}`, { method: 'POST', params: { status } });
        await audit({ action: kind, target: `•••• ${card.last4}`, stripe_id: id, status: 'succeeded' });
        return respond({ status: card.status });
      } catch (error) {
        await audit({ action: kind, stripe_id: id, status: 'failed', error: (error as Error).message });
        throw error;
      }
    }

    if (action === 'invoices') {
      const rows = await list('invoices', { limit: 100 });
      return respond({ invoices: rows.filter((row) => row.currency === 'usd').map((row) => ({
        id: row.id, number: row.number ?? null, customer: row.customer_name || row.customer_email || null, email: row.customer_email ?? null,
        description: row.description ?? '', amountDue: row.amount_due, amountPaid: row.amount_paid, total: row.total, status: row.status,
        dueDate: row.due_date, created: row.created, url: row.hosted_invoice_url ?? null,
      })) });
    }

    if (action === 'invoice_create') {
      const email = text(body.email, 200).toLowerCase();
      const name = text(body.name, 200);
      const description = text(body.description, 500);
      const amount = cents(body.amount);
      const days = typeof body.daysUntilDue === 'number' && Number.isInteger(body.daysUntilDue) && body.daysUntilDue >= 1 && body.daysUntilDue <= 120 ? body.daysUntilDue : null;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !name || !description || !amount || !days) {
        return fail('Enter the customer’s name and email, a description, an amount and days until due.');
      }
      try {
        const existing = await list('customers', { email, limit: 1 });
        const customer = existing[0] ?? await stripe('customers', { method: 'POST', params: { email, name } });
        const invoice = await stripe('invoices', { method: 'POST', params: {
          customer: customer.id, collection_method: 'send_invoice', days_until_due: days, description,
          pending_invoice_items_behavior: 'exclude', 'metadata[flown_created_by]': user.id, 'metadata[flown_purpose]': 'invoice',
        } });
        await stripe('invoiceitems', { method: 'POST', params: { customer: customer.id, invoice: invoice.id, amount, currency: 'usd', description } });
        await audit({ action: 'invoice_create', target: `${name} <${email}>`, amount_cents: amount, stripe_id: invoice.id, status: 'succeeded' });
        return respond({ id: invoice.id });
      } catch (error) {
        await audit({ action: 'invoice_create', target: email, amount_cents: amount, status: 'failed', error: (error as Error).message });
        throw error;
      }
    }

    if (action === 'invoice_send') {
      const id = stripeId(body.invoice, 'in');
      if (!id) return fail('Choose an invoice.');
      try {
        const current = await stripe(`invoices/${id}`);
        if (current.status === 'draft') await stripe(`invoices/${id}/finalize`, { method: 'POST', params: { auto_advance: false } });
        else if (current.status !== 'open') return fail('Only draft or open invoices can be sent.');
        const sent = await stripe(`invoices/${id}/send`, { method: 'POST' });
        await audit({ action: 'invoice_send', target: sent.customer_email ?? '', amount_cents: sent.amount_due, stripe_id: id, status: 'succeeded' });
        return respond({ status: sent.status, url: sent.hosted_invoice_url ?? null });
      } catch (error) {
        await audit({ action: 'invoice_send', stripe_id: id, status: 'failed', error: (error as Error).message });
        throw error;
      }
    }

    if (action === 'payments') {
      const rows = await list('charges', { limit: 100 });
      return respond({ payments: rows.filter((row) => row.currency === 'usd').map((row) => ({
        id: row.id, amount: row.amount, refunded: row.amount_refunded, status: row.status, paid: !!row.paid, created: row.created,
        description: row.description ?? '', name: row.billing_details?.name ?? null, email: row.billing_details?.email ?? row.receipt_email ?? null,
        purpose: purposeOf(row), receiptUrl: row.receipt_url ?? null,
      })) });
    }

    if (action === 'reimbursement_pay') {
      const id = typeof body.id === 'string' && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : null;
      const routing = text(body.routingNumber, 9);
      const accountNumber = text(body.accountNumber, 17);
      const holder = text(body.holderName, 120);
      if (!id || !validRouting(routing) || !/^\d{4,17}$/.test(accountNumber) || !holder) {
        return fail('Enter the account holder’s name, a valid 9-digit routing number and an account number.');
      }
      const { data: row, error } = await db.from('finance_reimbursements').select('id,requester_id,title,amount_cents,status').eq('id', id).maybeSingle();
      if (error) throw new Error('The reimbursement couldn’t be loaded.');
      if (!row || row.status !== 'approved') return fail('Only approved reimbursements can be paid.');
      if (row.requester_id === user.id) return fail('Someone other than the requester must pay this reimbursement.', 403);
      const last4 = accountNumber.slice(-4);
      try {
        const account = await defaultFinancialAccount();
        const payment = await stripe('treasury/outbound_payments', {
          method: 'POST',
          // One payout per reimbursement, even if the request is retried.
          idempotency: `reimbursement-${row.id}`,
          params: {
            financial_account: account.id, amount: row.amount_cents, currency: 'usd',
            description: `Reimbursement: ${row.title}`.slice(0, 200), statement_descriptor: 'FLOWN REIMB',
            'destination_payment_method_data[type]': 'us_bank_account',
            'destination_payment_method_data[us_bank_account][routing_number]': routing,
            'destination_payment_method_data[us_bank_account][account_number]': accountNumber,
            'destination_payment_method_data[us_bank_account][account_holder_type]': 'individual',
            'destination_payment_method_data[billing_details][name]': holder,
            'metadata[flown_reimbursement]': row.id,
          },
        });
        const { error: saveError } = await caller.rpc('finance_record_stripe_payout', { p_id: row.id, p_payment_id: payment.id, p_last4: last4 });
        if (saveError) console.error('Reimbursement was paid but not marked paid', row.id, payment.id, saveError.message);
        await audit({ action: 'reimbursement_pay', target: `${row.title} → •••• ${last4}`, amount_cents: row.amount_cents, stripe_id: payment.id, status: 'succeeded' });
        return respond({ id: payment.id, status: payment.status, recorded: !saveError });
      } catch (error) {
        await audit({ action: 'reimbursement_pay', target: `${row.title} → •••• ${last4}`, amount_cents: row.amount_cents, status: 'failed', error: (error as Error).message });
        throw error;
      }
    }

    return fail('Unknown Finance action.');
  } catch (error) {
    if (error instanceof StripeError) return fail(error.message, error.status);
    console.error(error);
    return fail(error instanceof Error ? error.message : 'Stripe request failed.', 500);
  }
});
