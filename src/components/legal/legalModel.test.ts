import { describe, expect, it } from 'vitest';
import { EMPTY_DATA, KINDS, attentionItems, complianceHealth, dashboardStats, fileKind, isPendingSignature, signatureRows, fillTemplate, legalRoute, parseReminders, toRow, validateRecord, type LegalData } from './legalModel';

const ID = '3f1c2a4e-9b7d-4c1e-8a2f-0d6e5b4c3a21';
const data = (values: Partial<LegalData>): LegalData => ({ ...EMPTY_DATA, entities: [{ id: 'e1', name: 'Flown' }], ...values });

describe('legal routes', () => {
  it('reads sections, sub-pages and record ids, and rejects unknown paths', () => {
    expect(legalRoute('/legal')).toEqual({ section: 'dashboard' });
    expect(legalRoute('/legal/matters/holds?focus=x')).toEqual({ section: 'matters', sub: 'holds' });
    expect(legalRoute(`/legal/contracts/${ID}`)).toEqual({ section: 'contracts', id: ID });
    expect(legalRoute('/legal/nowhere')).toEqual({ section: null });
    expect(legalRoute('/legal/contracts/a/b')).toEqual({ section: null });
  });
});

describe('legal forms', () => {
  it('requires fields, checks formats and clears hidden conditional fields', () => {
    expect(validateRecord(KINDS.policy, { provider: '', category: 'general_liability', status: 'active', renewal_status: 'not_started' })).toBe('Insurance provider is required.');
    expect(validateRecord(KINDS.policy, { provider: 'Acme', category: 'general_liability', status: 'active', renewal_status: 'not_started', effective_date: '2027-02-01', expiration_date: '2027-01-01' }))
      .toBe('The policy must expire after it takes effect.');
    expect(validateRecord(KINDS.person_requirement, { title: 'NDA', kind: 'confidentiality', status: 'received' })).toBe('Attach the document or agreement that was received.');
    const row = toRow(KINDS.ip, { title: 'Mast clamp', category: 'engineering_design', status: 'documented', public_disclosure_planned: '2027-03-01', confidential: 'true' });
    expect(row.public_disclosure_planned).toBeNull();
    expect(row.confidential).toBe(true);
    expect(toRow(KINDS.risk, { title: 'Battery fire', category: 'safety', likelihood: '2', severity: '5', status: 'open' })).toMatchObject({ likelihood: 2, severity: 5 });
  });

  it('accepts only sensible reminder days', () => {
    expect(parseReminders('30, 7 1 7')).toEqual([30, 7, 1]);
    expect(parseReminders('400')).toBe('Reminder days must be whole numbers from 0 to 365.');
  });

  it('fills template placeholders and leaves blanks for missing values', () => {
    expect(fillTemplate('Between {{ party }} and {{Flown_Name}} on {{date}}.', { party: 'Ridge Ranch', flown_name: 'Flown' })).toBe('Between Ridge Ranch and Flown on ____________.');
  });
});

describe('needs attention', () => {
  const today = '2027-01-10';
  it('starts empty apart from asking for the organization record', () => {
    expect(attentionItems(EMPTY_DATA, today).map((item) => item.key)).toEqual(['entity']);
    expect(attentionItems(data({}), today)).toEqual([]);
  });

  it('flags lapsed and expiring records from stored dates, overdue first', () => {
    const items = attentionItems(data({
      contracts: [
        { id: 'c1', name: 'Site lease', status: 'active', end_date: '2027-01-01', reference_number: 'CTR-2027-0001' },
        { id: 'c2', name: 'Sensor supply', status: 'active', end_date: '2027-02-01' },
      ],
      contractFiles: [{ id: 'f1', contract_id: 'c1' }, { id: 'f2', contract_id: 'c2' }],
      compliance: [{ id: 'r1', name: 'Part 107 certificate', status: 'not_reviewed' }],
      policies: [{ id: 'p1', provider: 'Acme', status: 'active', expiration_date: '2027-02-15', renewal_status: 'not_started' }],
      links: [{ id: 'l1', source_type: 'policy', source_id: 'p1', target_type: 'document', target_id: 'd1' }],
    }), today);
    expect(items.map((item) => [item.key, item.tone])).toEqual([
      ['contract-lapsed:c1', 'overdue'], ['contract-exp:c2', 'soon'], ['policy-renew:p1', 'soon'], ['comp-review:r1', 'review'],
    ]);
  });

  it('does not count unverified compliance as compliant', () => {
    const stats = dashboardStats(data({ compliance: [{ id: 'a', status: 'compliant', verified_at: null }, { id: 'b', status: 'compliant', verified_at: '2027-01-01T00:00:00Z' }] }), today);
    expect(stats.complianceVerified).toBe(1);
  });
});

describe('legal overview helpers', () => {
  it('reports no compliance status until requirements exist, and never calls unverified work compliant', () => {
    expect(complianceHealth(data({})).health).toBe('none');
    expect(complianceHealth(data({ compliance: [{ id: 'a', status: 'compliant', verified_at: null }] })).health).toBe('attention');
    expect(complianceHealth(data({ compliance: [{ id: 'a', status: 'compliant', verified_at: '2027-01-01' }, { id: 'b', status: 'non_compliant' }] })).label).toBe('1 non-compliant');
    expect(complianceHealth(data({ compliance: [{ id: 'a', status: 'compliant', verified_at: '2027-01-01' }, { id: 'b', applicability: 'not_applicable' }] })).health).toBe('good');
  });

  it('only counts pending signatures on live contracts', () => {
    const rows = signatureRows(data({
      contracts: [{ id: 'c1', status: 'pending_signature' }, { id: 'c2', status: 'ended' }],
      parties: [{ id: 'p1', contract_id: 'c1', signature_status: 'pending' }, { id: 'p2', contract_id: 'c2', signature_status: 'pending' }, { id: 'p3', contract_id: 'gone', signature_status: 'pending' }],
    }));
    expect(rows.map((row) => row.party.id)).toEqual(['p1', 'p2']);
    expect(rows.filter(isPendingSignature).map((row) => row.party.id)).toEqual(['p1']);
  });

  it('names file kinds from the MIME type or the extension', () => {
    expect(fileKind('application/pdf')).toBe('pdf');
    expect(fileKind('', 'Bylaws.DOCX')).toBe('word');
    expect(fileKind('text/csv', 'x.csv')).toBe('sheet');
    expect(fileKind('image/png')).toBe('image');
    expect(fileKind(null, null)).toBe('file');
  });
});
