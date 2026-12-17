export const providers = ['x', 'youtube', 'linkedin', 'instagram'] as const;
export type Provider = typeof providers[number];
export type Tokens = { access: string; refresh?: string; expires?: number };
export type Account = { id: string; provider: Provider; external_id: string; name: string };
export type Delivery = { id: string; post_id: string; account_id: string; approved_by: string; caption: string; title: string; privacy: string | null; made_for_kids: boolean | null; media_id: string | null };
export type Media = { mime: string; bytes: number; signedUrl: string };

const config = {
  x: ['https://x.com/i/oauth2/authorize', 'https://api.x.com/2/oauth2/token', 'tweet.read tweet.write users.read offline.access'],
  youtube: ['https://accounts.google.com/o/oauth2/v2/auth', 'https://oauth2.googleapis.com/token', 'https://www.googleapis.com/auth/youtube.force-ssl https://www.googleapis.com/auth/youtube.upload'],
  linkedin: ['https://www.linkedin.com/oauth/v2/authorization', 'https://www.linkedin.com/oauth/v2/accessToken', 'r_organization_admin r_organization_social w_organization_social'],
  instagram: ['https://www.instagram.com/oauth/authorize', 'https://api.instagram.com/oauth/access_token', 'instagram_business_basic,instagram_business_content_publish,instagram_business_manage_comments'],
} as const;
const secretPrefix = (provider: Provider) => `BRAND_${provider.toUpperCase()}`;
export const env = (key: string) => Deno.env.get(key) || '';
const required = (key: string) => {
  const value = env(key);
  if (!value) throw new Error('This provider is not configured in Brand.');
  return value;
};
const credentials = (provider: Provider) => ({
  client_id: required(`${secretPrefix(provider)}_CLIENT_ID`),
  client_secret: required(`${secretPrefix(provider)}_CLIENT_SECRET`),
});
export const configured = (provider: Provider) => Boolean(
  env('BRAND_TOKEN_KEY') && env(`${secretPrefix(provider)}_CLIENT_ID`) && env(`${secretPrefix(provider)}_CLIENT_SECRET`) &&
  (provider !== 'linkedin' || (/^\d{6}$/.test(env('BRAND_LINKEDIN_API_VERSION')) && /^\d+$/.test(env('BRAND_LINKEDIN_ORGANIZATION_ID')))) &&
  (provider !== 'instagram' || /^v\d+\.\d+$/.test(env('BRAND_INSTAGRAM_API_VERSION'))),
);
export const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
export const digest = async (value: string) => base64url(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))));
const json = (value: unknown) => ({ 'Content-Type': 'application/json', body: JSON.stringify(value) });

export class PlatformError extends Error {
  constructor(public status: number, public uncertain = false) {
    super(status === 401 ? 'The account authorization expired. Reconnect it in Integrations.'
      : status === 403 ? 'The provider did not grant this action. Check the app permissions and account access.'
      : status === 429 ? 'The provider rate limit was reached.'
      : status ? `The provider returned HTTP ${status}.` : 'The provider did not return a confirmed result.');
  }
}

async function request(url: string | URL, init: RequestInit = {}, commit = false) {
  let response: Response;
  try { response = await fetch(url,{ ...init, redirect:'error', signal:AbortSignal.timeout(35_000) }); }
  catch { throw new PlatformError(0,commit); }
  if (!response.ok) throw new PlatformError(response.status,commit && response.status>=500);
  return response;
}

type Data = Record<string, unknown>;
const object = (value: unknown): Data => value && typeof value === 'object' && !Array.isArray(value) ? value as Data : {};
const items = (value: unknown) => Array.isArray(value) ? value.map(object) : [];
const str = (value: unknown) => typeof value === 'string' || typeof value === 'number' ? String(value) : '';
const number = (value: unknown) => {
  if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+$/.test(value))) return undefined;
  const result = Number(value);
  return Number.isSafeInteger(result) && result >= 0 ? result : undefined;
};
function token(data: Data, previous?: Tokens): Tokens {
  const access = str(data.access_token);
  if (!access) throw new Error('The provider did not issue an access token.');
  const ttl = number(data.expires_in);
  return { access, refresh: str(data.refresh_token) || previous?.refresh, expires: ttl ? Date.now()+ttl*1000 : undefined };
}
const bearer = (access: string) => ({ Authorization:`Bearer ${access}` });
const linkedIn = (access: string) => ({ ...bearer(access),'LinkedIn-Version':required('BRAND_LINKEDIN_API_VERSION'),'X-Restli-Protocol-Version':'2.0.0' });
const instagram = (path: string) => `https://graph.instagram.com/${required('BRAND_INSTAGRAM_API_VERSION')}/${path}`;

export async function authorizationUrl(provider: Provider, callback: string, state: string, verifier: string) {
  const url = new URL(config[provider][0]);
  url.search = new URLSearchParams({ client_id:credentials(provider).client_id,redirect_uri:callback,response_type:'code',state,scope:config[provider][2] }).toString();
  if (provider === 'x') {
    url.searchParams.set('code_challenge',await digest(verifier));
    url.searchParams.set('code_challenge_method','S256');
  }
  if (provider === 'youtube') {
    url.searchParams.set('access_type','offline');
    url.searchParams.set('prompt','consent');
  }
  if (provider === 'instagram') url.searchParams.set('enable_fb_login','0');
  return url.href;
}

async function exchange(provider: Provider, params: Record<string,string>) {
  const { client_id,client_secret } = credentials(provider);
  const headers: Record<string,string> = { 'Content-Type':'application/x-www-form-urlencoded' };
  if (provider === 'x') headers.Authorization = `Basic ${btoa(`${client_id}:${client_secret}`)}`;
  const body = provider === 'instagram' ? new FormData() : new URLSearchParams();
  for (const [key,value] of Object.entries({ ...params,...(provider === 'x' ? {} : { client_id,client_secret }) })) body.append(key,value);
  return object(await (await request(config[provider][1],{ method:'POST',headers:provider === 'instagram' ? undefined : headers,body })).json());
}

export async function authorize(provider: Provider, callback: string, code: string, verifier: string) {
  const data = await exchange(provider,{ grant_type:'authorization_code',code,redirect_uri:callback,...(provider === 'x' ? { code_verifier:verifier } : {}) });
  let tokens = token(data);
  if (provider === 'instagram') {
    const url = new URL('https://graph.instagram.com/access_token');
    url.search = new URLSearchParams({ grant_type:'ig_exchange_token',client_secret:credentials(provider).client_secret,access_token:tokens.access }).toString();
    tokens = token(object(await (await request(url)).json()));
  }
  let id = '', name = '', handle = '';
  if (provider === 'x') {
    const row = object(object(await (await request('https://api.x.com/2/users/me',{ headers:bearer(tokens.access) })).json()).data);
    id=str(row.id); name=str(row.name); handle=str(row.username);
  } else if (provider === 'youtube') {
    const row = items(object(await (await request('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true',{ headers:bearer(tokens.access) })).json()).items)[0] ?? {};
    id=str(row.id); name=str(object(row.snippet).title); handle=str(object(row.snippet).customUrl);
  } else if (provider === 'linkedin') {
    id=required('BRAND_LINKEDIN_ORGANIZATION_ID');
    const org=`urn:li:organization:${id}`;
    const acl=object(await (await request('https://api.linkedin.com/rest/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED&count=100',{ headers:linkedIn(tokens.access) })).json());
    if (!items(acl.elements).some(row => (row.organization ?? row.organizationTarget)===org)) throw new Error('Authorize using an administrator of the configured LinkedIn company page.');
    const row=object(await (await request(`https://api.linkedin.com/rest/organizations/${encodeURIComponent(id)}`,{ headers:linkedIn(tokens.access) })).json());
    name=str(row.localizedName); handle=str(row.vanityName);
  } else {
    const row=object(await (await request(instagram('me?fields=user_id,username,name'),{ headers:bearer(tokens.access) })).json());
    id=str(row.user_id ?? row.id); name=str(row.name ?? row.username); handle=str(row.username);
  }
  if (!id || !name) throw new Error('No eligible social account was returned.');
  return { id,name,handle,tokens };
}

export async function refresh(provider: Provider, previous: Tokens): Promise<Tokens> {
  if (provider === 'instagram') {
    const url = new URL('https://graph.instagram.com/refresh_access_token');
    url.search = new URLSearchParams({ grant_type:'ig_refresh_token',access_token:previous.access }).toString();
    return token(object(await (await request(url)).json()),previous);
  }
  if (!previous.refresh) throw new PlatformError(401);
  return token(await exchange(provider,{ grant_type:'refresh_token',refresh_token:previous.refresh }),previous);
}

export async function publish(account: Account, access: string, delivery: Delivery, media: Media | null) {
  const id = encodeURIComponent(account.external_id);
  if (account.provider==='x') {
    const payload=json({ text:delivery.caption });
    const response=await request('https://api.x.com/2/tweets',{ method:'POST',headers:{ ...bearer(access),'Content-Type':payload['Content-Type'] },body:payload.body },true);
    const external=str(object(object(await response.json()).data).id);
    if (!external) throw new PlatformError(0,true);
    return { external,url:`https://x.com/i/web/status/${encodeURIComponent(external)}`, result:{} };
  }
  if (account.provider==='linkedin') {
    const response=await request('https://api.linkedin.com/rest/posts',{ method:'POST',
      headers:{ ...linkedIn(access),'Content-Type':'application/json' },
      body:JSON.stringify({ author:`urn:li:organization:${account.external_id}`,commentary:delivery.caption,visibility:'PUBLIC',
        distribution:{ feedDistribution:'MAIN_FEED',targetEntities:[],thirdPartyDistributionChannels:[] },lifecycleState:'PUBLISHED',isReshareDisabledByAuthor:false }) },true);
    const external=response.headers.get('x-restli-id');
    if (!external) throw new PlatformError(0,true);
    return { external,url:`https://www.linkedin.com/feed/update/${encodeURIComponent(external)}/`,result:{} };
  }
  if (account.provider==='instagram') {
    if (!media || media.mime!=='image/jpeg') throw new Error('This Instagram delivery needs a JPEG.');
    const headers={ ...bearer(access),'Content-Type':'application/x-www-form-urlencoded' };
    const container=object(await (await request(instagram(`${id}/media`),{ method:'POST',headers,body:new URLSearchParams({ image_url:media.signedUrl,caption:delivery.caption }) })).json());
    if (!str(container.id)) throw new Error('Instagram did not create an image container.');
    const data=object(await (await request(instagram(`${id}/media_publish`),{ method:'POST',headers,body:new URLSearchParams({ creation_id:str(container.id) }) },true)).json());
    const external=str(data.id);
    if (!external) throw new PlatformError(0,true);
    return { external,url:null,result:{} };
  }
  if (!media || media.mime!=='video/mp4') throw new Error('This YouTube delivery needs an MP4.');
  if (delivery.privacy!=='private' && env('BRAND_YOUTUBE_PUBLIC_UPLOADS')!=='true') throw new Error('YouTube public and unlisted uploads require an audited API project.');
  const file=await (await request(media.signedUrl)).arrayBuffer();
  if (file.byteLength!==media.bytes) throw new Error('The stored video size did not match the delivery.');
  const start=await request('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',{ method:'POST',
    headers:{ ...bearer(access),'Content-Type':'application/json','X-Upload-Content-Type':media.mime,'X-Upload-Content-Length':String(media.bytes) },
    body:JSON.stringify({ snippet:{ title:delivery.title,description:delivery.caption,categoryId:'28' },
      status:{ privacyStatus:delivery.privacy,selfDeclaredMadeForKids:delivery.made_for_kids } }) });
  const location=start.headers.get('location');
  if (!location) throw new Error('YouTube did not start a video upload.');
  const upload=new URL(location);
  if (upload.protocol!=='https:' || !['www.googleapis.com','youtube.googleapis.com'].includes(upload.hostname)) throw new Error('YouTube returned an unexpected upload address.');
  const row=object(await (await request(upload,{ method:'PUT',headers:{ ...bearer(access),'Content-Type':media.mime },body:file },true)).json());
  const external=str(row.id);
  if (!external) throw new PlatformError(0,true);
  return { external,url:`https://www.youtube.com/watch?v=${encodeURIComponent(external)}`,
    result:{ privacy:str(object(row.status).privacyStatus) || null } };
}

export type Comment = { external_id: string; author: string; body: string; occurred_at: string; can_reply: boolean };
export async function insights(account: Account, access: string, external?: string) {
  const id=encodeURIComponent(account.external_id);
  const post=encodeURIComponent(external ?? '');
  const headers=bearer(access);
  let values: Record<string,number|undefined> = {};
  let comments: Comment[] = [];
  if (account.provider==='x') {
    const row=object(object(await (await request(external ? `https://api.x.com/2/tweets/${post}?tweet.fields=public_metrics` : `https://api.x.com/2/users/${id}?user.fields=public_metrics`,{ headers })).json()).data);
    const m=object(row.public_metrics);
    values=external ? { likes:number(m.like_count),comments:number(m.reply_count),shares:number(m.retweet_count),impressions:number(m.impression_count) } : { followers:number(m.followers_count) };
  } else if (account.provider==='youtube') {
    const data=object(await (await request(`https://www.googleapis.com/youtube/v3/${external ? 'videos' : 'channels'}?part=statistics&id=${external ? post : id}`,{ headers })).json());
    const m=object(items(data.items)[0]?.statistics);
    values=external ? { views:number(m.viewCount),likes:number(m.likeCount),comments:number(m.commentCount) }
      : { subscribers:m.hiddenSubscriberCount===true ? undefined : number(m.subscriberCount) };
  } else if (account.provider==='instagram') {
    const data=object(await (await request(instagram(external ? `${post}?fields=like_count,comments_count` : `${id}?fields=followers_count`),{ headers })).json());
    values=external ? { likes:number(data.like_count),comments:number(data.comments_count) } : { followers:number(data.followers_count) };
  }
  if (external && (account.provider==='instagram' || account.provider==='youtube') && (values.comments ?? 0)>0) {
    try {
      if (account.provider==='instagram') {
        const row=object(await (await request(instagram(`${post}/comments?fields=id,text,username,timestamp&limit=50`),{ headers })).json());
        comments=items(row.data).map(c=>({ external_id:str(c.id),author:str(c.username),body:str(c.text),occurred_at:str(c.timestamp),can_reply:true }));
      } else {
        const row=object(await (await request(`https://www.googleapis.com/youtube/v3/commentThreads?part=snippet&order=time&maxResults=50&videoId=${post}`,{ headers })).json());
        comments=items(row.items).map(row=>{
          const item=object(object(row.snippet).topLevelComment), c=object(item.snippet);
          return { external_id:str(item.id),author:str(c.authorDisplayName),body:str(c.textOriginal),occurred_at:str(c.publishedAt),can_reply:object(row.snippet).canReply===true };
        });
      }
    } catch (error) {
      if (!(error instanceof PlatformError) || ![403,404].includes(error.status)) throw error;
      return { values,comments,inboxUnavailable:true };
    }
  }
  return { values,comments:comments.filter(c=>c.external_id && c.body && Number.isFinite(Date.parse(c.occurred_at))),inboxUnavailable:false };
}

export async function reply(account: Account, access: string, comment: string, body: string) {
  if (account.provider==='instagram') {
    await request(instagram(`${encodeURIComponent(comment)}/replies`),{ method:'POST',
      headers:{ ...bearer(access),'Content-Type':'application/x-www-form-urlencoded' },body:new URLSearchParams({ message:body }) },true);
  } else if (account.provider==='youtube') {
    await request('https://www.googleapis.com/youtube/v3/comments?part=snippet',{ method:'POST',headers:{ ...bearer(access),'Content-Type':'application/json' },
      body:JSON.stringify({ snippet:{ parentId:comment,textOriginal:body } }) },true);
  } else throw new Error('Replies are not available through this integration.');
}
