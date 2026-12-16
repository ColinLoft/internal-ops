export const money = (cents: number) => new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD',
}).format(cents / 100);

export const accounts = [
  { id: 'operating', label: 'Operating', suffix: '4821', opening: 1540000, description: 'Day-to-day operations' },
  { id: 'reserve', label: 'Equipment reserve', suffix: '1064', opening: 860000, description: 'Shop and station equipment' },
];

type Transaction = {
  id: string; label: string; category: string; account: string; date: string; cents: number; status: 'Posted' | 'Pending';
};

export const transactions: Transaction[] = [
  { id: 'TX-110', label: 'Station pilot deposit', category: 'Project income', account: 'operating', date: '2026-12-14', cents: 360000, status: 'Posted' },
  { id: 'TX-109', label: 'Shop materials', category: 'Equipment', account: 'reserve', date: '2026-12-12', cents: -48250, status: 'Posted' },
  { id: 'TX-108', label: 'Field site travel', category: 'Travel', account: 'operating', date: '2026-12-09', cents: -11800, status: 'Pending' },
  { id: 'TX-107', label: 'Telemetry hosting', category: 'Software', account: 'operating', date: '2026-12-04', cents: -14900, status: 'Posted' },
  { id: 'TX-106', label: 'Outreach workshop', category: 'Project income', account: 'operating', date: '2026-11-22', cents: 135000, status: 'Posted' },
  { id: 'TX-105', label: 'Sensor mounts', category: 'Equipment', account: 'reserve', date: '2026-11-14', cents: -28900, status: 'Posted' },
  { id: 'TX-104', label: 'Field test supplies', category: 'Equipment', account: 'operating', date: '2026-10-24', cents: -62500, status: 'Posted' },
  { id: 'TX-103', label: 'Station installation', category: 'Project income', account: 'operating', date: '2026-10-07', cents: 240000, status: 'Posted' },
  { id: 'TX-102', label: 'Print shop consumables', category: 'Equipment', account: 'reserve', date: '2026-09-19', cents: -18750, status: 'Posted' },
  { id: 'TX-101', label: 'Field workshop deposit', category: 'Project income', account: 'operating', date: '2026-09-10', cents: 92000, status: 'Posted' },
];

export const posted = transactions.filter((item) => item.status === 'Posted');
export const balance = (account: typeof accounts[number]) =>
  account.opening + posted.filter((item) => item.account === account.id).reduce((sum, item) => sum + item.cents, 0);
export const totalBalance = accounts.reduce((sum, account) => sum + balance(account), 0);

export const periods = [
  { id: '2026-09', label: 'Sep' }, { id: '2026-10', label: 'Oct' },
  { id: '2026-11', label: 'Nov' }, { id: '2026-12', label: 'Dec' },
];

export const cashflow = (month: string) => ({
  in: posted.filter((item) => item.date.startsWith(month) && item.cents > 0).reduce((sum, item) => sum + item.cents, 0),
  out: -posted.filter((item) => item.date.startsWith(month) && item.cents < 0).reduce((sum, item) => sum + item.cents, 0),
});

export const sections = [
  { id: 'accounts', label: 'Accounts', description: 'Review sample balances and account activity.' },
  { id: 'transactions', label: 'Transactions', description: 'Search and filter the sample ledger.' },
  { id: 'cards', label: 'Cards', description: 'Review sample cards and spending limits.' },
  { id: 'invoices', label: 'Invoices', description: 'Review receivables and prepare invoice drafts.' },
  { id: 'bills', label: 'Bills & expenses', description: 'Review vendor bills and prepare bill and reimbursement drafts.' },
  { id: 'tax', label: 'Tax center', description: 'Organize records for your accountant. No returns are calculated or filed here.' },
  { id: 'reports', label: 'Reports', description: 'Review cash flow and export the sample ledger.' },
] as const;
export type FinanceSection = typeof sections[number]['id'];

export const demoRecords = {
  cards: [
    { id: 'CARD-01', label: 'Field operations', description: 'Virtual card ending in 4318', status: 'Active', cents: 250000 },
    { id: 'CARD-02', label: 'Shop purchasing', description: 'Physical card ending in 6204', status: 'Frozen', cents: 150000 },
  ],
  invoices: [
    { id: 'INV-104', label: 'Station pilot deposit', description: 'Dec 14, 2026', status: 'Paid', cents: 360000 },
    { id: 'INV-103', label: 'Site commissioning', description: 'Jan 5, 2027', status: 'Open', cents: 185000 },
    { id: 'INV-102', label: 'Field test support', description: 'Dec 7, 2026', status: 'Overdue', cents: 74000 },
  ],
  bills: [
    { id: 'BILL-08', label: 'Shop materials', description: 'Dec 12, 2026', status: 'Paid', cents: 48250 },
    { id: 'BILL-09', label: 'Enclosure fabrication', description: 'Dec 22, 2026', status: 'Open', cents: 62000 },
  ],
} as const;

export const draftKinds = {
  send: { label: 'Send money', titleLabel: 'Recipient', amountLabel: 'Amount' },
  request: { label: 'Request money', titleLabel: 'Payer', amountLabel: 'Amount' },
  transfer: { label: 'Transfer', titleLabel: 'Transfer memo', amountLabel: 'Amount' },
  deposit: { label: 'Deposit', titleLabel: 'Deposit description', amountLabel: 'Amount' },
  invoice: { label: 'Create invoice', titleLabel: 'Customer or invoice title', amountLabel: 'Invoice total' },
  bill: { label: 'Record bill', titleLabel: 'Vendor or bill title', amountLabel: 'Bill total' },
  expense: { label: 'Reimbursement', titleLabel: 'Expense description', amountLabel: 'Amount' },
  card: { label: 'Request card', titleLabel: 'Card label', amountLabel: 'Spending limit' },
} as const;
export type DraftKind = keyof typeof draftKinds;
export type FinanceDraft = { id: string; kind: DraftKind; title: string; cents: number; accountId: string; toAccountId?: string };

export function ledgerCsv(rows: Transaction[]) {
  return ['ID,Description,Category,Account,Date,Amount (USD),Status', ...rows.map((row) =>
    [row.id, row.label, row.category, accounts.find((account) => account.id === row.account)?.label ?? row.account,
      row.date, (row.cents / 100).toFixed(2), row.status].map((value) => `"${value.replace(/"/g, '""')}"`).join(','))].join('\r\n');
}
