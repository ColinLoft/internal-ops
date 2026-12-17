import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { serveWithCors } from '../_shared/cors.ts';
import { authorizationUrl, authorize, base64url, configured, digest, env, insights, PlatformError,
  providers, publish, refresh, reply, type Account, type Delivery, type Provider, type Tokens } from './providers.ts';

const respond = (value: unknown,status=200) => Response.json(value,{ status,headers:{ 'Cache-Control':'no-store' } });
const bytes = (value: string) => Uint8Array.from(atob(value),char=>char.charCodeAt(0));
const encode = (buffer: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buffer)));
const uuid = (value: unknown): value is string => typeof value==='string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const providerOf = (value: unknown) => providers.find(provider=>provider===value);
const expires = (tokens: Tokens) => tokens.expires ? new Date(tokens.expires).toISOString() : null;
const safeError = (error: unknown) => error instanceof Error ? error.message : 'The Brand operation failed.';
const now = () => new Date().toISOString();
const sql = (error: { message: string } | null) => { if (error) throw new Error('Brand data could not be saved or loaded. Check the Edge Function and migration.'); };

async function key() {
  const raw=bytes(env('BRAND_TOKEN_KEY'));
  if (raw.length!==32) throw new Error('Brand token encryption is not configured.');
  return crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
}
async function encrypt(tokens: Tokens, binding: string) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ciphertext=await crypto.subtle.encrypt({ name:'AES-GCM',iv,additionalData:new TextEncoder().encode(binding) },await key(),new TextEncoder().encode(JSON.stringify(tokens)));
  return { ciphertext:encode(ciphertext),iv:encode(iv) };
}
function serviceClient(project: string) {
  return createClient(project,env('SUPABASE_SERVICE_ROLE_KEY'),{ auth:{ persistSession:false,autoRefreshToken:false } });
}
type Admin = ReturnType<typeof serviceClient>;
async function profile(db: Admin,id: string) {
  const result=await db.from('profiles').select('account_status,system_role').eq('id',id).maybeSingle();
  sql(result.error);
  return result.data?.account_status==='active' && ['admin','member'].includes(result.data.system_role) ? result.data.system_role : null;
}
async function activeAccount(db: Admin,id: string): Promise<Account> {
  const result=await db.from('brand_accounts').select('id,provider,external_id,name').eq('id',id).eq('status','connected').maybeSingle();
  sql(result.error);
  if (!result.data) throw new Error('Reconnect the account to continue.');
  return result.data as Account;
}
async function tokenFor(db: Admin,account: Account) {
  const result=await db.from('brand_tokens').select('ciphertext,iv,generation').eq('account_id',account.id).maybeSingle();
  sql(result.error);
  if (!result.data) throw new PlatformError(401);
  const binding=`${account.provider}:${account.external_id}`;
  const tokens=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({
    name:'AES-GCM',iv:bytes(result.data.iv),additionalData:new TextEncoder().encode(binding),
  },await key(),bytes(result.data.ciphertext)))) as Tokens;
  const renew=account.provider==='instagram' ? 7*86400_000 : 90_000;
  if (tokens.expires && tokens.expires <= Date.now()+renew) {
    const lease=new Date(Date.now()+90_000).toISOString();
    const claimed=await db.from('brand_tokens').update({ refresh_after:lease })
      .eq('account_id',account.id).eq('generation',result.data.generation)
      .or(`refresh_after.is.null,refresh_after.lt.${now()}`).select('account_id').maybeSingle();
    sql(claimed.error);
    if (!claimed.data) {
      if (tokens.expires>Date.now()+30_000) return tokens.access;
      throw new Error('Account credentials are being refreshed. Check the account and try again.');
    }
    let updated: Tokens;
    try { updated=await refresh(account.provider,tokens); }
    catch (error) {
      if (error instanceof PlatformError && [400,401].includes(error.status)) {
        if (tokens.expires>Date.now()+30_000) return tokens.access;
        throw new PlatformError(401);
      }
      throw error;
    }
    const saved=await db.from('brand_tokens').update({ ...await encrypt(updated,binding),generation:crypto.randomUUID(),refresh_after:null })
      .eq('account_id',account.id).eq('generation',result.data.generation).eq('refresh_after',lease).select('account_id').maybeSingle();
    sql(saved.error);
    if (!saved.data) throw new Error('The connection changed. Try again after checking its status.');
    sql((await db.from('brand_accounts').update({ expires_at:expires(updated),updated_at:now() }).eq('id',account.id).eq('status','connected')).error);
    return updated.access;
  }
  return tokens.access;
}

async function notification(db: Admin,delivery: Delivery,status: string) {
  if (!['failed','uncertain'].includes(status)) return;
  const preference=await db.from('brand_preferences').select('failed_posts').eq('profile_id',delivery.approved_by).maybeSingle();
  sql(preference.error);
  if (preference.data?.failed_posts===false) return;
  sql((await db.from('user_notifications').insert({ user_id:delivery.approved_by,type:'system',link_tab:'brand',
    title:status==='failed' ? 'A Brand post failed to publish' : 'A Brand post needs a publishing status check',
    link_path:`/brand/publishing/${delivery.post_id}` })).error);
}

async function deliver(db: Admin,delivery: Delivery) {
  let dispatch=false, succeeded=false;
  try {
    if (!await profile(db,delivery.approved_by)) throw new Error('The person who authorized this delivery no longer has Brand access.');
    const account=await activeAccount(db,delivery.account_id);
    const access=await tokenFor(db,account);
    let media=null;
    if (delivery.media_id) {
      const { data,error }=await db.from('brand_media').select('storage_path,mime,bytes').eq('id',delivery.media_id).single();
      sql(error);
      if (!data) throw new Error('The media file is unavailable.');
      const signed=await db.storage.from('brand-media').createSignedUrl(data.storage_path,900);
      if (signed.error || !signed.data?.signedUrl) throw new Error('The media file could not be opened.');
      media={ mime:data.mime,bytes:data.bytes,signedUrl:signed.data.signedUrl };
    }
    await activeAccount(db,delivery.account_id);
    dispatch=true;
    const result=await publish(account,access,delivery,media);
    succeeded=true;
    sql((await db.from('brand_deliveries').update({ status:'published',external_id:result.external,
      external_url:result.url,result:result.result,completed_at:now() }).eq('id',delivery.id).eq('status','sending')).error);
    return 'published';
  } catch (error) {
    const status=succeeded || (error instanceof PlatformError ? error.uncertain : dispatch && error instanceof SyntaxError) ? 'uncertain' : 'failed';
    const failure=status==='uncertain' ? 'The provider outcome could not be confirmed. Check the original account before trying again.' : safeError(error);
    sql((await db.from('brand_deliveries').update({ status,failure,completed_at:now() }).eq('id',delivery.id).eq('status','sending')).error);
    if (error instanceof PlatformError && error.status===401) {
      sql((await db.from('brand_accounts').update({ status:'expired',updated_at:now() }).eq('id',delivery.account_id).eq('status','connected')).error);
    }
    try { await notification(db,delivery,status); }
    catch { console.warn('Brand could not create a delivery notification',delivery.id); }
    return status;
  }
}

async function run(db: Admin,post: string | null) {
  const result=await db.rpc('brand_claim',{ p_post:post });
  sql(result.error);
  const delivery=(result.data as Delivery[] | null)?.[0];
  return { processed:delivery ? await deliver(db,delivery) : null };
}

async function sync(db: Admin,id: string) {
  const account=await activeAccount(db,id);
  if (account.provider==='linkedin') return { available:false };
  let access: string;
  try { access=await tokenFor(db,account); }
  catch (error) {
    if (error instanceof PlatformError && error.status===401)
      sql((await db.from('brand_accounts').update({ status:'expired',updated_at:now() }).eq('id',id).eq('status','connected')).error);
    throw error;
  }
  const records=await db.from('brand_deliveries').select('id,external_id').eq('account_id',id).eq('status','published').order('completed_at',{ ascending:false }).limit(5);
  sql(records.error);
  let inboxUnavailable=false;
  for (const delivery of [null,...(records.data ?? [])]) {
    const snapshot=await insights(account,access,delivery?.external_id);
    inboxUnavailable ||= snapshot.inboxUnavailable;
    if (Object.values(snapshot.values).some(value=>value!==undefined))
      sql((await db.from('brand_metrics').insert({ account_id:id,delivery_id:delivery?.id ?? null,values:snapshot.values })).error);
    if (snapshot.comments.length) sql((await db.from('brand_threads').upsert(snapshot.comments.map(comment=>({
      ...comment,account_id:id,delivery_id:delivery?.id ?? null,
    })),{ onConflict:'account_id,external_id',ignoreDuplicates:true })).error);
  }
  return { available:true,inboxUnavailable };
}

serveWithCors(async request=>{
  const project=env('SUPABASE_URL');
  const db=serviceClient(project);
  const callback=env('BRAND_REDIRECT_URI') || `${project}/functions/v1/brand`;
  const site=new URL('/brand/integrations',env('SITE_URL') || 'https://ops.flown.org');
  if (request.method==='GET') {
    const query=new URL(request.url).searchParams;
    const code=query.get('code'), nonce=query.get('state');
    let outcome='unconfirmed';
    if (nonce && /^[\w-]{43}$/.test(nonce)) {
      try {
        const state=await db.from('brand_oauth').delete().eq('state_hash',await digest(nonce)).gt('expires_at',now()).select().maybeSingle();
        sql(state.error);
        const provider=providerOf(state.data?.provider);
        if (state.data && provider && code && configured(provider) && await profile(db,state.data.actor)==='admin') {
          const account=await authorize(provider,callback,code,state.data.verifier);
          const encrypted=await encrypt(account.tokens,`${provider}:${account.id}`);
          sql((await db.rpc('brand_connect',{ p_provider:provider,p_external:account.id,p_name:account.name,p_handle:account.handle || null,
            p_actor:state.data.actor,p_cipher:encrypted.ciphertext,p_iv:encrypted.iv,p_expires:expires(account.tokens) })).error);
          outcome='connected';
        } else if (state.data && query.has('error')) outcome='declined';
      } catch (error) { console.warn('Brand OAuth did not complete',error instanceof PlatformError ? error.status : safeError(error)); }
    }
    site.searchParams.set('connection',outcome);
    return new Response(null,{ status:303,headers:{ Location:site.href,'Cache-Control':'no-store','Referrer-Policy':'no-referrer' } });
  }
  if (request.method!=='POST') return respond({ error:'Method not allowed.' },405);
  let body: Record<string,unknown>;
  try {
    const input=await request.json();
    if (!input || typeof input!=='object' || Array.isArray(input)) return respond({ error:'Invalid request.' },400);
    body=input;
  } catch { return respond({ error:'Invalid request.' },400); }
  if (body.action==='worker') {
    const secret=env('BRAND_WORKER_SECRET');
    const supplied=request.headers.get('x-brand-worker-secret');
    if (!secret || !supplied || await digest(supplied)!==await digest(secret)) return respond({ error:'Worker authorization required.' },401);
    if (env('BRAND_SCHEDULING_ENABLED')!=='true') return respond({ error:'The scheduling worker is disabled.' },503);
    sql((await db.from('brand_worker').update({ seen_at:now() }).eq('id',true)).error);
    return respond(await run(db,null));
  }
  const authorization=request.headers.get('Authorization');
  if (!authorization) return respond({ error:'Sign in to Brand.' },401);
  const caller=createClient(project,env('SUPABASE_ANON_KEY'),{ global:{ headers:{ Authorization:authorization } },auth:{ persistSession:false } });
  const { data:{ user } }=await caller.auth.getUser();
  const role=user ? await profile(db,user.id) : null;
  if (!user || !role) return respond({ error:'Brand is available to active staff.' },403);
  try {
    if (body.action==='status') {
      const heartbeat=await db.from('brand_worker').select('seen_at').eq('id',true).single();
      sql(heartbeat.error);
      return respond({ providers:Object.fromEntries(providers.map(p=>[p,configured(p)])),
        scheduling:env('BRAND_SCHEDULING_ENABLED')==='true' && Boolean(env('BRAND_WORKER_SECRET')) &&
          Date.parse(heartbeat.data?.seen_at ?? '')>Date.now()-180_000,
        publicYouTube:env('BRAND_YOUTUBE_PUBLIC_UPLOADS')==='true' });
    }
    if (body.action==='connect' || body.action==='disconnect') {
      if (role!=='admin') return respond({ error:'Only admins can manage social connections.' },403);
      if (body.action==='disconnect' && uuid(body.account)) {
        sql((await db.rpc('brand_disconnect',{ p_account:body.account,p_actor:user.id })).error);
        return respond({ disconnected:true });
      }
      const provider: Provider | undefined=providerOf(body.provider);
      if (!provider || !configured(provider)) return respond({ error:'The provider developer app has not been configured.' },503);
      const nonce=base64url(crypto.getRandomValues(new Uint8Array(32)));
      const verifier=base64url(crypto.getRandomValues(new Uint8Array(48)));
      sql((await db.from('brand_oauth').delete().lt('expires_at',now())).error);
      sql((await db.from('brand_oauth').insert({ state_hash:await digest(nonce),actor:user.id,provider,verifier,
        expires_at:new Date(Date.now()+10*60_000).toISOString() })).error);
      return respond({ url:await authorizationUrl(provider,callback,nonce,verifier) });
    }
    if (body.action==='deliver' && uuid(body.post)) return respond(await run(db,body.post));
    if (body.action==='sync' && uuid(body.account)) return respond(await sync(db,body.account));
    if (body.action==='reply' && uuid(body.thread) && typeof body.body==='string' && body.body.trim() && body.body.length<=1000) {
      const claimed=await db.from('brand_threads').update({ reply_pending_at:now() }).eq('id',body.thread).eq('can_reply',true)
        .is('reply_pending_at',null).is('replied_at',null).select().maybeSingle();
      sql(claimed.error);
      if (!claimed.data) return respond({ error:'This comment is already answered or its reply must be checked on the original platform.' },409);
      let completed=false;
      try {
        const account=await activeAccount(db,claimed.data.account_id);
        await reply(account,await tokenFor(db,account),claimed.data.external_id,body.body.trim());
        completed=true;
        sql((await db.from('brand_threads').update({ replied_at:now(),reply_pending_at:null,status:'open' }).eq('id',body.thread)).error);
        return respond({ replied:true });
      } catch (error) {
        if (!completed && !(error instanceof PlatformError && error.uncertain))
          sql((await db.from('brand_threads').update({ reply_pending_at:null }).eq('id',body.thread)).error);
        else return respond({ error:'The reply could not be confirmed. Check the original platform before trying again.' },502);
        throw error;
      }
    }
    return respond({ error:'Unknown Brand action.' },400);
  } catch (error) {
    return respond({ error:safeError(error) },error instanceof PlatformError ? 502 : 400);
  }
});
