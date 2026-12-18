-- Legal: organizational policies (code of conduct, handbook, privacy, safety) get their own document category.
alter table public.legal_documents drop constraint if exists legal_documents_category_check;
alter table public.legal_documents add constraint legal_documents_category_check check (category in (
  'governance', 'contracts', 'compliance', 'insurance', 'incidents', 'ip', 'personnel', 'aviation', 'operations', 'grants', 'policies', 'other'));
