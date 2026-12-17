import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { supabase } from '../../lib/supabase';
import { sha256Hex } from '../../lib/pdfFiles';
import { userFacingError } from '../../lib/userFacingError';
import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import type { User } from '../../types';
import { EMPTY_DATA, EMPTY_LOOKUPS, KINDS, toRow, validateRecord, type Kind, type LegalData, type Lookups, type Row } from './legalModel';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export const LEGAL_BUCKET = 'legal-documents';
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
const DOCUMENT_COLUMNS = 'id,title,category,description,status,tags,owner_id,access_policy,effective_date,expires_on,drive_item_id,current_version,created_by,created_at,updated_at';
const CONTRACT_COLUMNS = 'id,reference_number,name,contract_type,description,notes,status,value,currency,start_date,end_date,renewal_date,auto_renew,counterparty_name,counterparty_email,owner_id,counter_signer_id,organization_id,contact_id,grant_id,project_id,created_by,signature_requested_at,signed_at,ended_at,created_at,updated_at';

const SOURCES: [keyof LegalData, string, string, string?][] = [
  ['entities', 'legal_entities', '*', 'created_at'],
  ['governance', 'legal_governance_records', '*', 'updated_at'],
  ['board', 'legal_board_members', '*', 'person_name'],
  ['contracts', 'customer_contracts', CONTRACT_COLUMNS, 'updated_at'],
  ['contractFiles', 'customer_contract_files', 'id,contract_id,file_name,file_kind,version_number,mime_type,created_at', 'created_at'],
  ['parties', 'legal_contract_parties', '*', 'created_at'],
  ['reviews', 'legal_contract_reviews', '*', 'created_at'],
  ['amendments', 'legal_contract_amendments', '*', 'created_at'],
  ['templates', 'legal_templates', '*', 'name'],
  ['compliance', 'legal_compliance_requirements', '*', 'name'],
  ['complianceReviews', 'legal_compliance_reviews', '*', 'created_at'],
  ['policies', 'legal_insurance_policies', '*', 'expiration_date'],
  ['risks', 'legal_risks', '*', 'score'],
  ['claims', 'legal_claims', '*', 'created_at'],
  ['matters', 'legal_matters', '*', 'created_at'],
  ['holds', 'legal_holds', '*', 'created_at'],
  ['holdItems', 'legal_hold_items', '*', 'created_at'],
  ['ip', 'legal_ip_records', '*', 'updated_at'],
  ['contributors', 'legal_ip_contributors', '*', 'created_at'],
  ['people', 'legal_people', '*', 'full_name'],
  ['personRequirements', 'legal_person_requirements', '*', 'created_at'],
  ['documents', 'legal_documents', DOCUMENT_COLUMNS, 'updated_at'],
  ['versions', 'legal_document_versions', '*', 'created_at'],
  ['grants', 'legal_document_grants', '*', 'created_at'],
  ['links', 'legal_links', '*', 'created_at'],
  ['deadlines', 'legal_deadlines', '*', 'due_on'],
  ['tasks', 'legal_tasks', '*', 'due_on'],
];
const DESCENDING = new Set(['governance', 'contracts', 'contractFiles', 'reviews', 'amendments', 'complianceReviews', 'claims', 'matters', 'holds', 'ip', 'documents', 'versions', 'risks']);
export const LIVE_TABLES = [...new Set(SOURCES.map(([, table]) => table))];

export type DocumentMeta = { title: string; category: string; status?: string; description?: string; tags?: string[]; effective_date?: string | null; expires_on?: string | null; access_policy?: string };
export type FormState = { kind: Kind; record?: Row | null; fixed?: Record<string, unknown>; preset?: Record<string, string>; title?: string; onSaved?: (row: Row) => void };

export type LegalApi = {
  data: LegalData; lookups: Lookups; users: User[]; me: User; loading: boolean; error: string; reload: () => Promise<void>;
  userName: (id: unknown) => string;
  notify: (message: string) => void;
  openForm: (state: FormState) => void;
  confirm: (options: { title: string; message?: string; confirmLabel?: string; variant?: 'danger' | 'primary' }) => Promise<boolean>;
  save: (kind: Kind, values: Record<string, string>, record?: Row | null, fixed?: Record<string, unknown>) => Promise<{ error: string | null; row?: Row }>;
  patch: (table: string, id: string, values: Record<string, unknown>, done?: string) => Promise<string | null>;
  insert: (table: string, values: Record<string, unknown>, done?: string) => Promise<{ error: string | null; row?: Row }>;
  remove: (kind: Kind, row: Row) => Promise<boolean>;
  rpc: (name: string, args: Record<string, unknown>, done?: string) => Promise<{ error: string | null; data?: unknown }>;
  upload: (file: File, meta: DocumentMeta, attachTo?: { type: string; id: string }) => Promise<{ error: string | null; id?: string; duplicateOf?: Row }>;
  addVersion: (documentId: string, file: File, note: string) => Promise<string | null>;
  openVersion: (version: Row, purpose: 'view' | 'download') => Promise<string | null>;
  link: (sourceType: string, sourceId: string, targetType: string, targetId: string) => Promise<string | null>;
  unlink: (link: Row) => Promise<void>;
};

export const LegalContext = createContext<LegalApi | null>(null);
export const useLegal = () => {
  const api = useContext(LegalContext);
  if (!api) throw new Error('useLegal must be used inside the Legal workspace.');
  return api;
};

/** Loads every Legal table the signed-in member can read, plus the lookups Legal links to. */
export function useLegalData() {
  const [data, setData] = useState<LegalData>(EMPTY_DATA);
  const [lookups, setLookups] = useState<Lookups>(EMPTY_LOOKUPS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const results = await Promise.all(SOURCES.map(([key, table, columns, order]) => {
      let query = supabase.from(table).select(columns).limit(5000);
      if (order) query = query.order(order, { ascending: !DESCENDING.has(key), nullsFirst: false });
      return query;
    }));
    const failure = results.find((result) => result.error)?.error;
    if (failure) {
      setError(/legal_|does not exist|PGRST205/.test(failure.message)
        ? 'Legal needs its database update. Apply the Flown Legal migration, then reload.'
        : userFacingError(failure, 'Legal records could not be loaded.'));
      setLoading(false);
      return;
    }
    const next = { ...EMPTY_DATA };
    SOURCES.forEach(([key], index) => { next[key] = (results[index].data ?? []) as unknown as Row[]; });
    setData(next);
    setError('');
    setLoading(false);
  }, []);

  const loadLookups = useCallback(async () => {
    // Each lookup is optional: a member without access to a module simply sees no choices from it.
    const settle = async <T,>(query: PromiseLike<{ data: T[] | null; error: unknown }>) => { const result = await query; return result.error ? [] : (result.data ?? []); };
    const [orgs, contacts, grants, projects, meetings, flownRecords, driveItems] = await Promise.all([
      settle(supabase.from('crm_organizations').select('id,name').order('name').limit(2000)),
      settle(supabase.from('crm_contacts').select('id,name,email,organization_id').order('name').limit(3000)),
      settle(supabase.from('grants').select('id,name').order('name').limit(2000)),
      settle(supabase.from('program_projects').select('id,name').order('name').limit(2000)),
      settle(supabase.from('meetings').select('id,topic,starts_at').order('starts_at', { ascending: false }).limit(500)),
      settle(supabase.from('flown_records').select('id,title,module_key,record_type').is('archived_at', null).is('deleted_at', null).order('title').limit(2000)),
      settle(supabase.from('drive_items').select('id,name,mime_type,storage_path').eq('item_type', 'file').is('deleted_at', null).order('updated_at', { ascending: false }).limit(1000)),
    ]);
    setLookups({ orgs, contacts, grants, projects, meetings, flownRecords, driveItems } as Lookups);
  }, []);

  useEffect(() => { void load(); void loadLookups(); }, [load, loadLookups]);
  useLiveRefresh(load, LIVE_TABLES);
  return { data, lookups, loading, error, reload: load };
}

export const safeFileName = (value: string) => value.replace(/[^\w.-]+/g, '_').replace(/^_+/, '').slice(-150) || 'document';

/** Extracts searchable text from PDFs and plain-text files. Other formats are stored without text. */
export async function extractText(file: File): Promise<string> {
  try {
    if (file.type.startsWith('text/') || /\.(txt|md|csv)$/i.test(file.name)) return (await file.text()).slice(0, 400_000);
    if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) return '';
    const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
    const pdf = await task.promise;
    const pages: string[] = [];
    let length = 0;
    for (let index = 1; index <= Math.min(pdf.numPages, 300) && length < 400_000; index += 1) {
      const content = await (await pdf.getPage(index)).getTextContent();
      const text = content.items.map((item) => ('str' in item ? item.str : '')).join(' ').replace(/\s+/g, ' ').trim();
      pages.push(text);
      length += text.length;
    }
    await task.destroy();
    return pages.join('\n\n').slice(0, 400_000);
  } catch (error) {
    console.warn('Document text could not be extracted:', error);
    return '';
  }
}

type Deps = { me: User; data: LegalData; reload: () => Promise<void>; notify: (message: string) => void };

/** Mutations shared by every Legal page. All checks also run in the database. */
export function legalMutations({ me, data, reload, notify }: Deps) {
  const fail = (error: unknown, fallback: string) => userFacingError(error, fallback);

  const save: LegalApi['save'] = async (kind, values, record, fixed = {}) => {
    const def = KINDS[kind];
    const problem = validateRecord(def, values);
    if (problem) return { error: problem };
    const row = { ...toRow(def, values), ...fixed };
    if (!record) {
      if (kind === 'contract') Object.assign(row, { created_by: me.id, owner_id: row.owner_id ?? me.id });
      if (def.fields.some((field) => field.key === 'owner_id') && kind !== 'contract' && row.owner_id == null && kind !== 'task') row.owner_id = me.id;
    }
    const query = record
      ? supabase.from(def.table).update(row).eq('id', record.id).select().single()
      : supabase.from(def.table).insert(row).select().single();
    const { data: saved, error } = await query;
    if (error) return { error: fail(error, `The ${def.noun} was not saved.`) };
    await reload();
    notify(record ? `${capital(def.noun)} saved.` : `${capital(def.noun)} added.`);
    return { error: null, row: saved as Row };
  };

  const patch: LegalApi['patch'] = async (table, id, values, done) => {
    const { error } = await supabase.from(table).update(values).eq('id', id);
    if (error) return fail(error, 'That change was not saved.');
    await reload();
    if (done) notify(done);
    return null;
  };

  const insert: LegalApi['insert'] = async (table, values, done) => {
    const { data: row, error } = await supabase.from(table).insert(values).select().single();
    if (error) return { error: fail(error, 'That record was not added.') };
    await reload();
    if (done) notify(done);
    return { error: null, row: row as Row };
  };

  const rpc: LegalApi['rpc'] = async (name, args, done) => {
    const { data: result, error } = await supabase.rpc(name, args);
    if (error) return { error: fail(error, 'That action did not complete.') };
    await reload();
    if (done) notify(done);
    return { error: null, data: result };
  };

  const upload: LegalApi['upload'] = async (file, meta, attachTo) => {
    if (file.size > MAX_FILE_BYTES) return { error: 'Files must be 50 MB or smaller.' };
    if (!file.size) return { error: 'That file is empty.' };
    const bytes = new Uint8Array(await file.arrayBuffer());
    const sha256 = await sha256Hex(bytes);
    const existing = data.versions.find((version) => version.sha256 === sha256);
    if (existing) {
      const document = data.documents.find((row) => row.id === existing.document_id);
      if (document) return { error: null, duplicateOf: document };
    }
    const created = await supabase.from('legal_documents').insert({
      title: meta.title.trim() || file.name, category: meta.category, status: meta.status ?? 'final', description: meta.description ?? '',
      tags: meta.tags ?? [], effective_date: meta.effective_date || null, expires_on: meta.expires_on || null,
      access_policy: meta.access_policy ?? 'workspace', owner_id: me.id, created_by: me.id,
    }).select('id').single();
    if (created.error || !created.data) return { error: fail(created.error, 'The document was not created.') };
    const id = created.data.id as string;
    const path = `${id}/${crypto.randomUUID()}-${safeFileName(file.name)}`;
    const stored = await supabase.storage.from(LEGAL_BUCKET).upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
    if (stored.error) {
      await supabase.from('legal_documents').delete().eq('id', id);
      return { error: fail(stored.error, 'The file could not be uploaded.') };
    }
    const version = await supabase.from('legal_document_versions').insert({
      document_id: id, file_name: file.name.slice(0, 250), storage_path: path, mime_type: file.type || 'application/octet-stream',
      file_size: file.size, sha256, uploaded_by: me.id, note: 'Original upload',
    });
    if (version.error) {
      await supabase.storage.from(LEGAL_BUCKET).remove([path]);
      await supabase.from('legal_documents').delete().eq('id', id);
      return { error: fail(version.error, 'The document version was not recorded.') };
    }
    const text = await extractText(file);
    if (text) await supabase.from('legal_documents').update({ content_text: text }).eq('id', id);
    if (attachTo) await supabase.from('legal_links').insert({ source_type: attachTo.type, source_id: attachTo.id, target_type: 'document', target_id: id });
    await reload();
    notify(`${file.name} uploaded.`);
    return { error: null, id };
  };

  const addVersion: LegalApi['addVersion'] = async (documentId, file, note) => {
    if (file.size > MAX_FILE_BYTES) return 'Files must be 50 MB or smaller.';
    const sha256 = await sha256Hex(new Uint8Array(await file.arrayBuffer()));
    if (data.versions.some((version) => version.document_id === documentId && version.sha256 === sha256)) return 'This exact file is already a version of this document.';
    const path = `${documentId}/${crypto.randomUUID()}-${safeFileName(file.name)}`;
    const stored = await supabase.storage.from(LEGAL_BUCKET).upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
    if (stored.error) return fail(stored.error, 'The file could not be uploaded.');
    const version = await supabase.from('legal_document_versions').insert({
      document_id: documentId, file_name: file.name.slice(0, 250), storage_path: path, mime_type: file.type || 'application/octet-stream',
      file_size: file.size, sha256, uploaded_by: me.id, note: note.trim().slice(0, 500),
    });
    if (version.error) {
      await supabase.storage.from(LEGAL_BUCKET).remove([path]);
      return fail(version.error, 'The new version was not recorded.');
    }
    const text = await extractText(file);
    await supabase.from('legal_documents').update({ content_text: text }).eq('id', documentId);
    await reload();
    notify(`New version of ${file.name} uploaded.`);
    return null;
  };

  const openVersion: LegalApi['openVersion'] = async (version, purpose) => {
    const document = data.documents.find((row) => row.id === version.document_id);
    if (document?.access_policy === 'restricted') {
      await supabase.rpc('legal_log_access', { p_record_type: 'document', p_record_id: document.id, p_label: String(document.title ?? ''), p_purpose: purpose });
    }
    const { data: signed, error } = await supabase.storage.from(LEGAL_BUCKET).createSignedUrl(String(version.storage_path), 300,
      purpose === 'download' ? { download: String(version.file_name) } : undefined);
    if (error || !signed) { notify(fail(error, 'The file could not be opened.')); return null; }
    return signed.signedUrl;
  };

  const link: LegalApi['link'] = async (sourceType, sourceId, targetType, targetId) => {
    const { error } = await supabase.from('legal_links').insert({ source_type: sourceType, source_id: sourceId, target_type: targetType, target_id: targetId });
    if (error) return error.code === '23505' ? 'Those records are already linked.' : fail(error, 'The link was not saved.');
    await reload();
    notify('Linked.');
    return null;
  };

  const unlink: LegalApi['unlink'] = async (row) => {
    const { error } = await supabase.from('legal_links').delete().eq('id', row.id);
    if (error) notify(fail(error, 'The link was not removed.'));
    else { await reload(); notify('Link removed.'); }
  };

  return { save, patch, insert, rpc, upload, addVersion, openVersion, link, unlink };
}

const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
