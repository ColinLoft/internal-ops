import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

export const jsonResponse = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

export const clientsFor = async (request: Request) => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const authorization = request.headers.get('Authorization');
  if (!supabaseUrl || !anonKey || !serviceRoleKey) throw new Error('Agent service is missing Supabase configuration.');
  if (!authorization) throw new Error('Authentication required.');

  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
  });
  const { data: { user }, error } = await callerClient.auth.getUser();
  if (error || !user) throw new Error('Authentication required.');
  const adminClient = createClient(supabaseUrl, serviceRoleKey);
  return { adminClient, callerClient, user };
};
