import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { followWorkspaceLink } from '../../lib/navigate';
import { supabase } from '../../lib/supabase';
import type { Media } from './brandModel';

export function BrandLink({ href,children,primary,className,label }: { href:string; children:ReactNode; primary?:boolean; className?:string; label?:string }) {
  const click=(event:MouseEvent<HTMLAnchorElement>)=>followWorkspaceLink(event,href);
  return <a className={[primary ? 'br-primary' : '',className ?? ''].filter(Boolean).join(' ') || undefined} href={href} onClick={click} aria-label={label}>{children}</a>;
}
export async function brandCall<T>(body:Record<string,unknown>) {
  const { data,error }=await supabase.functions.invoke<T>('brand',{ body });
  if (error) {
    if (error.context instanceof Response) {
      const payload=await error.context.json().catch(()=>null);
      if (typeof payload?.error==='string') throw new Error(payload.error);
    }
    throw new Error(error.message);
  }
  if (!data) throw new Error('Brand returned no response.');
  return data;
}
const AUTHORIZATION_HOSTS=['x.com','accounts.google.com','www.linkedin.com','www.instagram.com'];
/** Sends the browser to a provider's sign-in page, but only to the providers Brand connects to. */
export function openAuthorization(address:string) {
  const url=new URL(address);
  if (url.protocol!=='https:' || !AUTHORIZATION_HOSTS.includes(url.hostname)) throw new Error('Brand returned an unexpected authorization address.');
  window.location.assign(url.href);
}
export async function startConnection(provider:string) {
  const result=await brandCall<{ url?:string }>({ action:'connect',provider });
  if (!result.url) throw new Error('Brand did not return an authorization address.');
  openAuthorization(result.url);
}
export type List<T> = { rows:T[]; error:string; loading:boolean; truncated:boolean };
export function useBrandList<T>(table:string,order:string,revision:number,columns='*',limit=250): List<T> {
  const [state,setState]=useState<List<T>>({ rows:[],error:'',loading:true,truncated:false });
  useEffect(()=>{
    let active=true;
    void supabase.from(table).select(columns,{ count:'exact' }).order(order,{ ascending:false }).limit(limit).then(({ data,error,count })=>{
      if (active) setState({ rows:(data ?? []) as T[],loading:false,error:error?.message ?? '',truncated:(count ?? 0)>limit });
    });
    return ()=>{ active=false; };
  },[table,order,columns,revision,limit]);
  return state;
}
export function ListState<T>({ list,empty,children }: { list:List<T>; empty:string; children:(rows:T[])=>ReactNode }) {
  if (list.error) return <p role="alert" className="br-error">{list.error}</p>;
  if (list.loading) return <p role="status">Loading…</p>;
  if (!list.rows.length) return <p className="br-muted">{empty}</p>;
  return <>{list.truncated && <p className="br-muted">Showing the most recent {list.rows.length} records.</p>}{children(list.rows)}</>;
}
export function downloadCsv(name:string,content:string) {
  const url=URL.createObjectURL(new Blob([content],{ type:'text/csv;charset=utf-8' }));
  const anchor=document.createElement('a');
  anchor.href=url; anchor.download=name; anchor.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export async function mediaUrl(path:string,download?:string) {
  const { data,error }=await supabase.storage.from('brand-media').createSignedUrl(path,600,download ? { download } : undefined);
  if (error || !data?.signedUrl) throw new Error(error?.message ?? 'Media is unavailable.');
  return data.signedUrl;
}
export const brandMediaTypes='image/jpeg,image/png,image/webp,video/mp4,application/pdf';
export async function uploadBrandMedia(file:File,userId:string,details:Partial<Pick<Media,'name'|'folder'|'tags'|'description'|'campaign_id'>>={}) {
  if (!brandMediaTypes.split(',').includes(file.type) || !file.size || file.size>20*1024*1024)
    throw new Error('Choose a supported image, MP4, or PDF up to 20 MB.');
  const path=`${userId}/${crypto.randomUUID()}-${file.name.replace(/[^\w.-]+/g,'_').slice(-120)}`;
  const uploaded=await supabase.storage.from('brand-media').upload(path,file,{ contentType:file.type,upsert:false });
  if (uploaded.error) throw new Error(uploaded.error.message);
  const { data,error }=await supabase.from('brand_media').insert({ ...details,name:details.name || file.name,
    mime:file.type,bytes:file.size,storage_path:path }).select().single<Media>();
  if (error || !data) throw new Error('The upload succeeded, but its library entry could not be confirmed. Check the library before uploading again.');
  return data;
}
