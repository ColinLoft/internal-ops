import { navigate } from '../../lib/navigate';
import type { LegalApi } from './legalStore';

export const QUICK_ACTIONS: { label: string; run: (api: LegalApi) => void }[] = [
  { label: 'Create document', run: () => navigate('/legal/documents?new=upload') },
  { label: 'Add contract', run: (api) => api.openForm({ kind: 'contract', onSaved: (row) => navigate(`/legal/contracts/${row.id}`) }) },
  { label: 'Add compliance requirement', run: (api) => api.openForm({ kind: 'compliance', onSaved: (row) => navigate(`/legal/compliance?focus=${row.id}`) }) },
  { label: 'Record incident', run: (api) => api.openForm({ kind: 'matter', preset: { kind: 'incident' }, title: 'Record an incident', onSaved: (row) => navigate(`/legal/matters/${row.id}`) }) },
  { label: 'Add insurance policy', run: (api) => api.openForm({ kind: 'policy', onSaved: (row) => navigate(`/legal/insurance?focus=${row.id}`) }) },
  { label: 'Create legal matter', run: (api) => api.openForm({ kind: 'matter', preset: { kind: 'matter', category: 'other' }, title: 'Create a legal matter', onSaved: (row) => navigate(`/legal/matters/${row.id}`) }) },
];
