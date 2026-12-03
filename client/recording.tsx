import { useEffect, useRef, useState } from 'react';
import { enqueueRecord, listRecords, markRecord, publishWithClaim, cachedCount, applyCount,
  type CheckpointView, type CheckpointRef, type Draft, type PendingRecord, type RecordGrant } from './checkpoint';
import { lockWork, requireLease } from './lease';
import { preview } from './preview';

type Props = {
  item:{id:string;revision:number;stocktake:string;scope:string;frozen_pack_size:number};
  storageKey:string;draft:Draft;view:CheckpointView;token?:string;writable:boolean;
  headers:()=>Record<string,string>|undefined;
  read:(path:string)=>Promise<any>;
  onQueued:(view:CheckpointView)=>void;
  parent:CheckpointRef|null;
  onConfirmed:(command:PendingRecord, revision:number)=>Promise<void>;
};

export function Recording({item,storageKey,draft,view,token,writable,headers,read,onQueued,parent,onConfirmed}:Props) {
  const [grant,setGrant]=useState<RecordGrant>();
  const [entries,setEntries]=useState<Awaited<ReturnType<typeof listRecords>>>([]);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [shared,setShared]=useState<Awaited<ReturnType<typeof cachedCount>>>();
  const active=useRef(false);
  const countKey=JSON.stringify([item.scope,item.stocktake,item.id]);
  useEffect(()=>{
    let live=true;
    async function load(){
      const pending=await listRecords(storageKey);
      if(live)setEntries(pending);
      const answer=await read('/api/record-grant');
      if(live && answer.itemId===item.id)setGrant(answer.grant);
    }
    void load().catch(()=>{if(live)setMessage('Recording authority unavailable. Pending work is retained.');});
    return ()=>{live=false;};
  },[storageKey,countKey,item.id,read]);

  async function perform(action:()=>Promise<void>) {
    if(active.current)return;
    active.current=true;setBusy(true);
    try {requireLease();await action();}
    catch {setMessage('Could not confirm the operation. Check its outcome before retrying.');}
    finally {active.current=false;setBusy(false);}
  }
  const quantity=preview(draft.mode,draft.cartons,draft.loose,item.frozen_pack_size);
  async function queue(){
    if(!token || !writable || !grant || quantity===null || quantity>2147483647)return;
    const command:PendingRecord={operationId:grant.signature+'.'+crypto.randomUUID(),grant,itemId:item.id,
      baseRevision:item.revision,mode:draft.mode,cartons:draft.mode==='units'?'':draft.cartons,loose:draft.loose,reason:null};
    const updated=await enqueueRecord(storageKey,view,token,command,draft,parent);
    onQueued(updated);
    setEntries(await listRecords(storageKey));
    setMessage('Record Count queued on this device.');
  }
  async function deliver(command:PendingRecord,lookup:boolean){
    if(!token || !writable)return;
    if(!lookup) await markRecord(storageKey,view,token,command,'unknown');
    const response=await publishWithClaim(view,token,()=>lookup ?
      fetch('/api/operations/'+encodeURIComponent(command.operationId),{headers:headers()}) :
      fetch('/api/recordings',{method:'POST',headers:{...headers(),'Content-Type':'application/json'},body:JSON.stringify(command)}));
    requireLease();
    if(response.status===401 || response.status===403){
      lockWork();return;
    }
    let disposition='unknown';
    let revision:number|undefined;
    if(response.ok || [409,410].includes(response.status)){
      const outcome=await response.json();
      if(outcome.operationId===command.operationId){
        disposition=outcome.disposition==='expired'?'expired-unconfirmed':outcome.disposition;
        if(Number.isSafeInteger(outcome.revision)) revision=outcome.revision;
      }
    }
    await markRecord(storageKey,view,token,command,disposition);
    setEntries(await listRecords(storageKey));
    setMessage(disposition==='recorded'?'Server confirmed Record Count.':'Recording outcome: '+disposition);
    if(disposition==='recorded' && revision!==undefined) {
      await onConfirmed(command,revision).catch(()=>setMessage('Server confirmed Record Count. Reopen the editor to refresh the row.'));
    }
  }
  async function refresh(){
    const old=await cachedCount(countKey);
    const path='/api/counts/'+encodeURIComponent(item.stocktake)+'/changes';
    let batch=await read(path+(old?'?after='+old.cursor+'&visibility='+old.visibility:''));
    if(!batch.snapshot && (!old || batch.after!==old.cursor || batch.rows.length!==batch.cursor-old.cursor ||
      batch.rows.some((entry:{cursor:number},i:number)=>entry.cursor!==old.cursor+i+1))) batch=await read(path);
    const rows=new Map((batch.snapshot?[]:old?.rows??[]).map(row=>[row.itemId,row] as const));
    for(const entry of batch.rows){const row=batch.snapshot?entry:entry.state;rows.set(row.itemId,row);}
    const next={cursor:batch.cursor,visibility:batch.visibility,rows:[...rows.values()]};
    await applyCount(countKey,old,next);setShared(next);
  }
  const latest=shared?.rows.find(r=>r.itemId===item.id);
  return <section aria-label="Official recording">
    {latest && <p>Shared official quantity {latest.quantity ?? 'blank'} · revision {latest.revision}</p>}
    {latest && latest.revision!==item.revision && <p role="status">Changed since viewed. Review the current row before recording.</p>}
    <button type="button" disabled={busy||!writable||!grant||quantity===null||quantity>2147483647||
      entries.some(entry=>!['recorded','closed'].includes(entry.disposition))||
      Boolean(latest && latest.revision!==item.revision)} onClick={()=>void perform(queue)}>Record Count</button>
    <button type="button" disabled={busy} onClick={()=>void perform(refresh)}>Refresh shared count</button>
    <ul>{entries.map(({command,disposition})=><li key={command.operationId}>
      {command.mode==='units'?command.loose:command.cartons+' cartons + '+command.loose} · {disposition}
      {disposition!=='recorded' && <>
        <button type="button" disabled={busy||!writable||disposition.startsWith('expired')||disposition==='closed'} onClick={()=>void perform(()=>deliver(command,false))}>Send recording</button>
        <button type="button" disabled={busy||!writable} onClick={()=>void perform(()=>deliver(command,true))}>Check outcome</button>
      </>}
    </li>)}</ul>
    <p role="status" aria-label="Recording status">{message}</p>
  </section>;
}
