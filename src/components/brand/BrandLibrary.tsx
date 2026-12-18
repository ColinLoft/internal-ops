import { useState, type FormEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { BrandLink, ListState, brandMediaTypes, uploadBrandMedia, type List } from './brandData';
import { MediaPreview } from './BrandPublishing';
import { brandHref,readable,type Campaign,type Delivery,type Media,type Post,type Reference } from './brandModel';

function useSave(reload:()=>void) {
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  async function save(work:()=>Promise<void>,done:string) {
    setError(''); setNotice(''); setBusy(true);
    try { await work(); reload(); setNotice(done); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'The record could not be saved.'); }
    finally { setBusy(false); }
  }
  return { busy,save,message:<>{error && <p role="alert" className="br-error">{error}</p>}{notice && <p role="status">{notice}</p>}</> };
}
const optional = (form:FormData,key:string) => String(form.get(key) ?? '').trim() || null;

export function Campaigns({ campaigns,posts,media,deliveries,reload }: { campaigns:List<Campaign>; posts:Post[]; media:Media[]; deliveries:Delivery[]; reload:()=>void }) {
  // The dashboard's "Create campaign" arrives with ?new and opens the form straight away.
  const [edit,setEdit]=useState<Campaign|null|undefined>(()=>new URLSearchParams(location.search).has('new') ? null : undefined);
  const { busy,save,message }=useSave(reload);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    await save(async()=>{
      const payload={ name:optional(form,'name'), objective:optional(form,'objective'),description:optional(form,'description'),
        starts_on:optional(form,'starts_on'),ends_on:optional(form,'ends_on'),notes:optional(form,'notes'),status:optional(form,'status') };
      const table=supabase.from('brand_campaigns');
      const { error }=await (edit ? table.update(payload).eq('id',edit.id) : table.insert(payload)).select('id').single();
      if (error) throw new Error(error.message);
      setEdit(undefined);
    },'Campaign saved.');
  }
  return <section className="br-panel br-stack">
    {message}<div className="br-row"><button type="button" className="br-primary" onClick={()=>setEdit(null)}>New campaign</button></div>
    {edit!==undefined && <form key={edit?.id ?? 'new'} className="br-inset br-stack" onSubmit={submit}><div className="br-form-grid">
      <label>Name<input name="name" required maxLength={200} defaultValue={edit?.name} /></label>
      <label>Status<select name="status" defaultValue={edit?.status ?? 'planned'}>{['planned','active','complete','archived'].map(status=><option key={status} value={status}>{readable(status)}</option>)}</select></label>
      <label>Start date<input name="starts_on" type="date" defaultValue={edit?.starts_on ?? ''} /></label>
      <label>End date<input name="ends_on" type="date" defaultValue={edit?.ends_on ?? ''} /></label>
      <label className="br-wide">Objective<input name="objective" defaultValue={edit?.objective ?? ''} /></label>
      <label className="br-wide">Description<textarea name="description" rows={3} defaultValue={edit?.description ?? ''} /></label>
      <label className="br-wide">Notes and updates<textarea name="notes" rows={3} defaultValue={edit?.notes ?? ''} /></label>
    </div><div className="br-row"><button disabled={busy}>Save campaign</button><button type="button" onClick={()=>setEdit(undefined)}>Cancel</button></div></form>}
    <ListState list={campaigns} empty="No campaigns yet.">{rows=><div className="br-stack">{rows.map(campaign=>{
      const related=posts.filter(post=>post.campaign_id===campaign.id);
      const shipped=deliveries.filter(delivery=>delivery.status==='published' && related.some(post=>post.id===delivery.post_id));
      return <details className="br-inset" key={campaign.id}><summary>{campaign.name} <small>{readable(campaign.status)}</small></summary>
        <div className="br-stack br-detail"><p>{campaign.objective}</p><p>{campaign.description}</p>
          {(campaign.starts_on || campaign.ends_on) && <p>{campaign.starts_on ?? 'Start not set'} to {campaign.ends_on ?? 'End not set'}</p>}
          {campaign.notes && <p className="br-preview">{campaign.notes}</p>}
          <p>{related.length} linked posts · {shipped.length} published deliveries in the loaded history</p>
          {related.map(post=><BrandLink key={post.id} href={brandHref('publishing',post.id)}>{post.title}</BrandLink>)}
          {media.filter(item=>item.campaign_id===campaign.id).map(item=><MediaPreview key={item.id} item={item} />)}
          <div className="br-row"><button onClick={()=>setEdit(campaign)}>Edit campaign</button><BrandLink href={`${brandHref('analytics')}?campaign=${campaign.id}`}>View campaign metrics</BrandLink></div>
        </div></details>;
    })}</div>}</ListState>
  </section>;
}

export function Library({ media,campaigns,userId,reload }: { media:List<Media>; campaigns:Campaign[]; userId:string; reload:()=>void }) {
  const [query,setQuery]=useState(''),[folder,setFolder]=useState(''),[edit,setEdit]=useState<Media|null|undefined>();
  const { busy,save,message }=useSave(reload);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    await save(async()=>{
      const values={ folder:optional(form,'folder'),tags:optional(form,'tags'),description:optional(form,'description'),campaign_id:optional(form,'campaign_id') };
      if (edit) {
        const { error }=await supabase.from('brand_media').update({ ...values,name:optional(form,'name') }).eq('id',edit.id).select('id').single();
        if (error) throw new Error(error.message);
      } else {
        const file=form.get('file');
        if (!(file instanceof File)) throw new Error('Select a file to upload.');
        await uploadBrandMedia(file,userId,{ ...values,name:optional(form,'name') || file.name });
      }
      setEdit(undefined);
    },edit ? 'Media details saved.' : 'Media uploaded.');
  }
  const folders=[...new Set(media.rows.flatMap(item=>item.folder ? [item.folder] : []))].sort();
  return <section className="br-panel br-stack">
    {message}<div className="br-row"><label>Search media<input value={query} onChange={event=>setQuery(event.target.value)} /></label>
      <label>Folder<select value={folder} onChange={event=>setFolder(event.target.value)}><option value="">All folders</option>
        {folders.map(name=><option key={name}>{name}</option>)}</select></label>
      <button className="br-primary" onClick={()=>setEdit(null)}>Upload media</button></div>
    {edit!==undefined && <form key={edit?.id ?? 'new'} className="br-inset br-stack" onSubmit={submit}><div className="br-form-grid">
      <label>Display name<input name="name" defaultValue={edit?.name} required={!!edit} /></label>
      {edit===null && <label>File (20 MB max)<input name="file" type="file" accept={brandMediaTypes} required /></label>}
      <label>Folder<input name="folder" defaultValue={edit?.folder ?? ''} /></label>
      <label>Tags<input name="tags" defaultValue={edit?.tags ?? ''} /></label>
      <label>Campaign<select name="campaign_id" defaultValue={edit?.campaign_id ?? ''}><option value="">None</option>
        {campaigns.map(campaign=><option key={campaign.id} value={campaign.id}>{campaign.name}</option>)}</select></label>
      <label className="br-wide">Description<textarea name="description" defaultValue={edit?.description ?? ''} rows={3} /></label>
    </div><div className="br-row"><button disabled={busy}>{edit ? 'Save details' : 'Upload file'}</button>
      <button type="button" onClick={()=>setEdit(undefined)}>Cancel</button></div></form>}
    <ListState list={media} empty="The shared media library is empty.">{rows=>{
      const filtered=rows.filter(item=>(!folder || folder===item.folder) && [item.name,item.tags,item.description].some(text=>text?.toLowerCase().includes(query.toLowerCase())));
      return filtered.length ? <div className="br-stack">{filtered.map(item=><details className="br-inset" key={item.id}><summary>{item.name} <small>{item.folder || item.mime}</small></summary>
        <div className="br-detail br-stack">{item.description && <p>{item.description}</p>}{item.tags && <small>{item.tags}</small>}
          <MediaPreview item={item} /><div><button onClick={()=>setEdit(item)}>Edit details</button></div></div></details>)}</div> : <p>No media matches these filters.</p>;
    }}</ListState>
  </section>;
}

const identityKinds=['logo','color','typography','guideline','tone','tagline','approved_media'];
export function ReferenceLibrary({ records,media,content,reload }: { records:List<Reference>; media:Media[]; content?:boolean; reload:()=>void }) {
  const [edit,setEdit]=useState<Reference|null|undefined>();
  const { busy,save,message }=useSave(reload);
  const kinds=content ? ['caption','hashtag'] : identityKinds;
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    await save(async()=>{
      const values={ title:optional(form,'title'),kind:optional(form,'kind'),body:optional(form,'body'),media_id:optional(form,'media_id') };
      const table=supabase.from('brand_reference');
      const { error }=await (edit ? table.update(values).eq('id',edit.id) : table.insert(values)).select('id').single();
      if (error) throw new Error(error.message);
      setEdit(undefined);
    },'Reference saved.');
  }
  return <section className="br-panel br-stack">
    <div className="br-row"><h2>{content ? 'Reusable captions and hashtags' : 'Flown identity'}</h2><button onClick={()=>setEdit(null)}>Add reference</button></div>
    {!content && <div className="br-brand-mark"><img src="/flown-logo.png" alt="Flown wordmark" /><div><b>Flown Operations</b><small>Workspace wordmark · Plus Jakarta Sans</small></div></div>}
    {message}
    {edit!==undefined && <form key={edit?.id ?? 'new'} className="br-inset br-stack" onSubmit={submit}><div className="br-form-grid">
      <label>Title<input name="title" defaultValue={edit?.title} maxLength={200} required /></label>
      <label>Type<select name="kind" defaultValue={edit?.kind ?? kinds[0]}>{kinds.map(kind=><option key={kind} value={kind}>{readable(kind)}</option>)}</select></label>
      {!content && <label>Media<select name="media_id" defaultValue={edit?.media_id ?? ''}><option value="">None</option>
        {media.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
      <label className="br-wide">Reference text<textarea name="body" rows={4} defaultValue={edit?.body ?? ''} /></label>
    </div><div className="br-row"><button disabled={busy}>Save reference</button><button type="button" onClick={()=>setEdit(undefined)}>Cancel</button></div></form>}
    <ListState list={{ ...records,rows:records.rows.filter(row=>kinds.includes(row.kind)) }} empty={content ? 'No reusable writing yet.' : 'No additional approved references have been added.'}>{rows=>
      <div className="br-stack">{rows.map(row=>{
        const item=media.find(item=>item.id===row.media_id);
        return <details className="br-inset" key={row.id}><summary>{row.title} <small>{readable(row.kind)}</small></summary>
          <div className="br-stack br-detail">{row.body && <p className="br-preview">{row.body}</p>}{item && <MediaPreview item={item} />}
          <div><button onClick={()=>setEdit(row)}>Edit reference</button></div></div></details>;
      })}</div>}</ListState>
  </section>;
}

type Contact = { id:string; name:string; role_title:string|null; email:string|null; phone:string|null;
  crm_organizations:{ name:string;category:string;website:string|null } | null };
export function BrandContacts({ contacts }: { contacts:List<Contact> }) {
  const [query,setQuery]=useState('');
  return <section className="br-panel br-stack">
    <p>Brand reads the shared contact directory using your existing CRM permissions. Manage contacts and communication history in CRM.</p>
    <div className="br-row"><label>Search contacts<input value={query} onChange={event=>setQuery(event.target.value)} /></label>
      <BrandLink href="/crm/contacts">Open CRM contacts</BrandLink></div>
    <ListState list={contacts} empty="There are no contacts visible to you.">{rows=><ul className="br-list">
      {rows.filter(contact=>[contact.name,contact.role_title,contact.email,contact.crm_organizations?.name,contact.crm_organizations?.category].some(value=>value?.toLowerCase().includes(query.toLowerCase()))).map(contact=>
        <li key={contact.id}><div>{contact.name}<small>{[contact.role_title,contact.crm_organizations?.name].filter(Boolean).join(' · ')}</small></div>
          <div>{contact.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}{contact.phone && <small>{contact.phone}</small>}</div></li>)}
    </ul>}</ListState>
  </section>;
}
