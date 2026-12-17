import { useState } from 'react';
import { BrandLink, downloadCsv, type List } from './brandData';
import { PLATFORM, brandHref, csv, formatTime, latestMetrics, readable, type Account, type Campaign, type Delivery, type Metric, type Post } from './brandModel';

const measures=['followers','subscribers','impressions','reach','engagement','likes','comments','shares','saves','views','profile_visits','link_clicks','click_through_rate'];

export function BrandInsights({ accounts,campaigns,metrics,deliveries,posts,initialCampaign,report }: {
  accounts:Account[]; campaigns:Campaign[]; metrics:List<Metric>; deliveries:Delivery[]; posts:Post[]; initialCampaign:string; report:boolean;
}) {
  const [account,setAccount]=useState(''),[campaign,setCampaign]=useState(initialCampaign),[period,setPeriod]=useState('30');
  const [measure,setMeasure]=useState('followers');
  const cutoff=Date.now()-Number(period)*86400000;
  const inPeriod=(stamp:string)=>Date.parse(stamp)>=cutoff;
  const accountById=new Map(accounts.map(row=>[row.id,row]));
  const postById=new Map(posts.map(row=>[row.id,row]));
  const matching=deliveries.filter(row=>(!account || row.account_id===account) &&
    (!campaign || postById.get(row.post_id)?.campaign_id===campaign));
  const ids=new Set(matching.map(row=>row.id));
  const observations=metrics.rows.filter(row=>(!account || row.account_id===account) &&
    (row.delivery_id ? ids.has(row.delivery_id) : !campaign));
  const current=observations.filter(row=>inPeriod(row.observed_at));
  const accountLatest=latestMetrics(current,false),deliveryLatest=latestMetrics(current,true);
  const audience=accounts.filter(row=>(!account || row.id===account) && !campaign);
  const rows=matching.filter(row=>inPeriod(row.completed_at ?? row.scheduled_at)).slice().sort((a,b)=>
    (b.completed_at ?? b.scheduled_at).localeCompare(a.completed_at ?? a.scheduled_at));
  const visibleMeasures=measures.filter(key=>rows.some(row=>deliveryLatest.get(row.id)?.values[key]!==undefined));
  const points=current.filter(row=>row.delivery_id===null && row.values[measure]!==undefined).slice().reverse();
  const series=new Map<string,Metric[]>();
  for (const point of points) {
    const list=series.get(point.account_id) ?? [];
    list.push(point); series.set(point.account_id,list);
  }
  function exportRows() {
    downloadCsv('flown-brand-report.csv',csv([
      ['Record','Account','Platform','Date','Status',...measures],
      ...[...accountLatest.values()].map(row=>['Audience',accountById.get(row.account_id)?.name ?? null,
        accountById.get(row.account_id)?.provider ?? null,row.observed_at,null,...measures.map(key=>row.values[key] ?? null)]),
      ...rows.map(row=>[postById.get(row.post_id)?.title ?? null,accountById.get(row.account_id)?.name ?? null,
        accountById.get(row.account_id)?.provider ?? null,row.completed_at ?? row.scheduled_at,row.status,
        ...measures.map(key=>deliveryLatest.get(row.id)?.values[key] ?? null)]),
    ]));
  }
  return <section className="br-panel br-stack br-report">
    <p>These are provider snapshots, not estimates. A missing value means it was not synced or the API did not provide it. Post metrics are cumulative at the time observed.</p>
    <div className="br-row br-no-print">
      <label>Account<select value={account} onChange={event=>setAccount(event.target.value)}><option value="">All accounts</option>
        {accounts.map(row=><option key={row.id} value={row.id}>{PLATFORM[row.provider]} · {row.name}</option>)}</select></label>
      <label>Campaign<select value={campaign} onChange={event=>setCampaign(event.target.value)}><option value="">All campaigns</option>
        {campaigns.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
      <label>Period<select value={period} onChange={event=>setPeriod(event.target.value)}>
        {[7,30,90,365].map(days=><option key={days} value={days}>Last {days} days</option>)}</select></label>
      {report ? <><button disabled={metrics.loading || !!metrics.error} onClick={exportRows}>Export CSV</button>
        <button disabled={metrics.loading || !!metrics.error} onClick={()=>window.print()}>Print / Save PDF</button></>
        : <BrandLink href={brandHref('accounts')}>Refresh account data</BrandLink>}
    </div>
    {metrics.error && <p className="br-error" role="alert">{metrics.error}</p>}
    {metrics.loading && <p role="status">Loading observations…</p>}
    {metrics.truncated && <p>Only the latest {metrics.rows.length} metric observations are loaded.</p>}
    <div className="br-stack"><h2>Audience and growth</h2>
      {audience.length ? <ul className="br-list">{audience.map(row=>{
        const key=row.provider==='youtube' ? 'subscribers' : 'followers';
        const latest=accountLatest.get(row.id), count=latest?.values[key];
        const previous=observations.filter(item=>item.delivery_id===null && item.account_id===row.id && Date.parse(item.observed_at)<cutoff &&
          Date.parse(item.observed_at)>=cutoff-Number(period)*86400000 && item.values[key]!==undefined)
          .sort((a,b)=>b.observed_at.localeCompare(a.observed_at))[0];
        const delta=count!==undefined && previous ? count-previous.values[key] : undefined;
        return <li key={row.id}><div><b>{row.name}</b><small>{PLATFORM[row.provider]}{latest ? ` · ${formatTime(latest.observed_at)}` : ''}</small></div>
          <div>{count===undefined ? 'Not available' : `${count.toLocaleString()} ${key}`}<small>{delta===undefined ? 'No prior period comparison' : `${delta>0 ? '+' : ''}${delta.toLocaleString()} vs. prior period`}</small></div></li>;
      })}</ul> : <p>{campaign ? 'Account-wide growth is not attributed to campaigns.' : 'No accounts to compare.'}</p>}
    </div>
    {!campaign && <div className="br-stack"><div className="br-row br-between"><h2>Audience history</h2><label className="br-no-print">Metric<select value={measure} onChange={event=>setMeasure(event.target.value)}>
      <option value="followers">Followers</option><option value="subscribers">Subscribers</option></select></label></div>
      {series.size ? [...series].map(([id,items])=>{
        const values=items.map(item=>item.values[measure]);
        const min=Math.min(...values),max=Math.max(...values);
        const start=Date.parse(items[0].observed_at),span=Math.max(1,Date.parse(items[items.length-1].observed_at)-start);
        return <figure className="br-inset br-chart" key={id}><figcaption>{accountById.get(id)?.name ?? 'Account'}: {values[0].toLocaleString()} to {values[values.length-1].toLocaleString()} {measure}</figcaption>
          {items.length>1 ? <svg viewBox="0 0 640 100" preserveAspectRatio="none" aria-hidden="true">
            <polyline fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" points={items.map((item,index)=>
              `${4+(Date.parse(item.observed_at)-start)/span*632},${max===min ? 50 : 92-(values[index]-min)/(max-min)*84}`).join(' ')} />
          </svg> : <small>One observation · {formatTime(items[0].observed_at)}</small>}
        </figure>;
      }) : <p>No observations for this metric and period.</p>}
    </div>}
    <div className="br-stack"><h2>Publishing activity and post performance</h2>
      {rows.length ? <div className="br-table-scroll"><table><thead><tr><th>Post</th><th>Account</th><th>Status</th><th>Activity date</th>
        {visibleMeasures.map(key=><th key={key}>{readable(key)}</th>)}
      </tr></thead><tbody>{rows.map(row=><tr key={row.id}><td><BrandLink href={brandHref('publishing',row.post_id)}>{postById.get(row.post_id)?.title ?? 'Open post'}</BrandLink></td>
        <td>{accountById.get(row.account_id)?.name ?? 'Account unavailable'}</td><td>{readable(row.status)}</td><td>{formatTime(row.completed_at ?? row.scheduled_at)}</td>
        {visibleMeasures.map(key=><td key={key}>{deliveryLatest.get(row.id)?.values[key]?.toLocaleString() ?? 'Not available'}</td>)}
      </tr>)}</tbody></table></div> : <p>No delivery activity in this period.</p>}
    </div>
  </section>;
}
