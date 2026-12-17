-- Trigger guards and the check-image helper run inside the database only; nobody calls them directly.
revoke all on function public.finance_check_guard() from public, anon, authenticated;
revoke all on function public.finance_document_version_guard() from public, anon, authenticated;
revoke all on function public.finance_reimbursement_guard() from public, anon, authenticated;
revoke all on function public.finance_check_image_ok(text) from public, anon, authenticated;
revoke all on function public.finance_touch() from public, anon, authenticated;
