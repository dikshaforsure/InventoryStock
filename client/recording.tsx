import { useEffect, useRef, useState } from 'react';
import { enqueueRecord, listRecords, markRecord, publishWithClaim, cachedCount, applyCount,
  stageResolution, listResolutions, markResolution,
  type CheckpointView, type CheckpointRef, type ConflictRef, type Draft, type PendingRecord, type RecordGrant,
  type ResolutionEntry } from './checkpoint';
import { lockWork, requireLease } from './lease';
import { preview } from './preview';
import { absentReceipt, blocksNewRecord, isSettled, maySend, refusedSend } from './outcome-state';
import { sentReason } from './draft-state';
import { withSelection } from './selection';
import { recall, remember } from './offline';

type Props = {
  // Hosted server: queued recordings send by themselves when online (owner decision, December 5, 2026).
  auto?:boolean;
  item:{id:string;revision:number;stocktake:string;scope:string;frozen_pack_size:number;expected_quantity?:number;lease:{issued:number}};
  storageKey:string;draft:Draft;view:CheckpointView;token?:string;writable:boolean;
  // The visible draft was saved against an earlier revision and has not been reviewed.
  stale:boolean;
  headers:()=>Record<string,string>|undefined;
  read:(path:string)=>Promise<any>;
  // The editor's input epoch; queue completion may acknowledge only the input it captured.
  inputEpoch:()=>number;
  onQueued:(view:CheckpointView,epoch:number,from:CheckpointView)=>void;
  // Another draft operation in this tab is running; one operation at a time.
  blocked:boolean;
  onBusy:(busy:boolean)=>void;
  parent:CheckpointRef|null;
  onConfirmed:(command:PendingRecord, revision:number)=>Promise<void>;
  // The official row changed without advancing this draft. Reload it so the editor can compare.
  onChanged:()=>Promise<void>;
};
type Observation = {id:string;actor:string;recordedAt:string;
  observation:{baseRevision:number;mode:string;cartons:string;loose:string;reason:string|null;quantity:number}};
type Conflict = {id:string;version:number;itemId:string;revision:number;quantity:number|null;resolved:boolean;
  observations:Observation[];decisions:{version:number;selected:string;quantity:number}[];canResolve:boolean;grant?:RecordGrant};

export function Recording({item,storageKey,draft,view,token,writable,stale,headers,read,inputEpoch,onQueued,blocked,onBusy,parent,onConfirmed,onChanged,auto=false}:Props) {
  const [grant,setGrant]=useState<RecordGrant>();
  const [entries,setEntries]=useState<Awaited<ReturnType<typeof listRecords>>>([]);
  const [resolutions,setResolutions]=useState<ResolutionEntry[]>([]);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [shared,setShared]=useState<Awaited<ReturnType<typeof cachedCount>>>();
  const [conflict,setConflict]=useState<Conflict>();
  const active=useRef(false);
  const countKey=JSON.stringify([item.scope,item.stocktake,item.id]);
  const actor=(()=>{try{return JSON.parse(item.scope)[1] as string;}catch{return '';}})();
  useEffect(()=>{
    let live=true;
    async function load(){
      const [pending,staged]=await Promise.all([listRecords(storageKey),listResolutions(storageKey)]);
      if(live){setEntries(pending);setResolutions(staged);}
      // Hosted: offline, Record Count queues under the grant this device last received for this line.
      const answer=await read(withSelection('/api/record-grant')).then(
        value=>{remember('grant:'+item.id,value);return value;},
        error=>{const kept=navigator.onLine?null:recall<{itemId:string;grant:RecordGrant}>('grant:'+item.id);if(!kept)throw error;return kept.body;});
      if(live && answer.itemId===item.id)setGrant(answer.grant);
    }
    void load().catch(()=>{if(live)setMessage('Recording authority unavailable. Pending work is retained.');});
    return ()=>{live=false;};
  },[storageKey,countKey,item.id,read]);

  async function perform(action:()=>Promise<void>) {
    if(active.current)return;
    active.current=true;setBusy(true);onBusy(true);
    try {requireLease();await action();}
    catch {setMessage('Could not confirm the operation. Check its outcome before retrying.');}
    finally {active.current=false;setBusy(false);onBusy(false);}
  }
  // Automatic delivery: a never-sent recording is sent. One whose outcome is unknown is first looked up (a read);
  // with no receipt it is sent again under the same operation ID, the accepted identical retry, which the
  // server's receipts keep to a single effect and which an expired command never passes. Each step runs at most
  // once until the next reconnection or retry tick, with the same checks as the buttons; a settled or
  // unsendable command is never sent.
  const tried=useRef(new Set<string>());
  const looked=useRef(new Set<string>());
  const autoSend=useRef<()=>void>(()=>{});
  autoSend.current=()=>{
    if(!auto || !navigator.onLine || active.current || blocked || !writable || !token)return;
    for(const entry of entries){
      const id=entry.command.operationId;
      if(!maySend('record',entry.disposition) || tried.current.has(id))continue;
      if(entry.disposition==='queued'){tried.current.add(id);void perform(()=>deliver(entry.command,false));return;}
      if(entry.disposition!=='unknown')continue;
      if(!looked.current.has(id)){looked.current.add(id);void perform(()=>deliver(entry.command,true));return;}
      tried.current.add(id);void perform(()=>deliver(entry.command,false));return;
    }
  };
  useEffect(()=>{autoSend.current();},[auto,entries,writable,blocked,token]);
  useEffect(()=>{
    if(!auto)return;
    const again=()=>{tried.current.clear();looked.current.clear();autoSend.current();};
    addEventListener('online',again);
    const timer=setInterval(again,20000);
    return ()=>{removeEventListener('online',again);clearInterval(timer);};
  },[auto]);
  const quantity=preview(draft.mode,draft.cartons,draft.loose,item.frozen_pack_size);
  // Hosted (owner decision, December 5, 2026, third): a quantity that differs from the expected one needs a reason
  // before Record Count. The server enforces the same rule.
  const needsReason=Boolean(auto) && quantity!==null && item.expected_quantity!==undefined &&
    quantity!==item.expected_quantity && !draft.reason?.trim();
  async function queue(){
    if(!token || !writable || stale || !grant || quantity===null || quantity>2147483647)return;
    const epoch=inputEpoch();
    // D-02: when online, compare with the shared row first. Offline, queue against the viewed revision.
    // The comparison is read-only: nothing is stored unless the command itself is queued.
    const seen=await read('/api/counts/'+encodeURIComponent(item.stocktake)+'/changes').catch(()=>undefined);
    const row:{itemId:string;revision:number}|undefined=seen?.rows?.find((r:{itemId:string})=>r.itemId===item.id);
    if(row && row.revision!==item.revision){
      setMessage('Changed since viewed. Review the current row before recording.');
      // Reload the row so the editor shows its compare-and-choose panel now.
      await onChanged().catch(()=>{});
      return;
    }
    const command:PendingRecord={operationId:grant.signature+'.'+crypto.randomUUID(),grant,itemId:item.id,
      baseRevision:item.revision,mode:draft.mode,cartons:draft.mode==='units'?'':draft.cartons,loose:draft.loose,reason:sentReason(draft.reason)};
    const updated=await enqueueRecord(storageKey,view,token,command,draft,parent);
    onQueued(updated,epoch,view);
    setEntries(await listRecords(storageKey));
    setMessage('Record Count queued on this device.');
  }
  async function deliver(command:PendingRecord,lookup:boolean){
    if(!token || !writable)return;
    if(!lookup) {
      const {disposition:known}=await markRecord(storageKey,view,token,command,'unknown');
      if(!maySend('record',known)) {
        setEntries(await listRecords(storageKey));setMessage(refusedSend('record',known));return;
      }
    }
    const response=await publishWithClaim(view,token,()=>lookup ?
      fetch('/api/operations/'+encodeURIComponent(command.operationId),{headers:headers()}) :
      fetch('/api/recordings',{method:'POST',headers:{...headers(),'Content-Type':'application/json'},body:JSON.stringify(command)}));
    requireLease();
    if(response.status===401 || response.status===403){
      lockWork();return;
    }
    let disposition='unknown';
    let revision:number|undefined;
    let contested:ConflictRef|undefined;
    if(response.ok || [409,410].includes(response.status)){
      const outcome=await response.json();
      if(outcome.operationId===command.operationId){
        disposition=outcome.disposition==='expired'?'expired-unconfirmed':outcome.disposition;
        if(Number.isSafeInteger(outcome.revision)) revision=outcome.revision;
        if(outcome.conflict) contested=outcome.conflict;
      }
    }
    if(lookup && disposition==='unknown'){
      // No receipt yet: the outcome stays as previously known.
      const stored=await listRecords(storageKey);
      setEntries(stored);
      setMessage(absentReceipt('record',stored.find(entry=>entry.command.operationId===command.operationId)?.disposition??'unknown'));
      return;
    }
    ({disposition}=await markRecord(storageKey,view,token,command,disposition));
    setEntries(await listRecords(storageKey));
    const announced=disposition==='recorded'?'Server confirmed Record Count.':
      disposition==='contested'?'Server kept this as a competing observation. The official quantity is contested.':
      'Recording outcome: '+disposition;
    if((disposition==='recorded' || disposition==='contested') && revision!==undefined) {
      // Announce only once the local draft reflects the confirmed recording, so the visible
      // status never describes a state that has not been written yet.
      const advanced=revision===command.baseRevision+1 && command.baseRevision===item.revision;
      const settled=await (advanced ? onConfirmed(command,revision) : onChanged()).then(()=>true,()=>false);
      setMessage(settled?announced:'Server confirmed Record Count. Reopen the editor to refresh the row.');
      await refresh().catch(()=>{});
    } else setMessage(announced);
  }
  async function refresh(){
    const old=await cachedCount(countKey);
    // H5-02 Q2: a cached view is continued only within the sign-in that wrote it. After reauthentication
    // it is replaced from a snapshot before use, so nothing cached under an earlier session is carried over.
    const session=item.lease.issued;
    const base=old?.session===session?old:undefined;
    const path='/api/counts/'+encodeURIComponent(item.stocktake)+'/changes';
    let batch=await read(path+(base?'?after='+base.cursor+'&visibility='+base.visibility:''));
    if(!batch.snapshot && (!base || batch.after!==base.cursor || batch.rows.length!==batch.cursor-base.cursor ||
      batch.rows.some((entry:{cursor:number},i:number)=>entry.cursor!==base.cursor+i+1))) batch=await read(path);
    const rows=new Map((batch.snapshot?[]:base?.rows??[]).map(row=>[row.itemId,row] as const));
    for(const entry of batch.rows){const row=batch.snapshot?entry:entry.state;rows.set(row.itemId,row);}
    const next={cursor:batch.cursor,visibility:batch.visibility,rows:[...rows.values()],session};
    await applyCount(countKey,old,next);setShared(next);
    return next;
  }
  // Conflict detail. A 404 means it is no longer available to this user (closed count or lost
  // access); say so instead of implying that something was sent.
  async function detail(id:string):Promise<Conflict|undefined>{
    const response=await fetch('/api/conflicts/'+encodeURIComponent(id),{headers:headers(),cache:'no-store'});
    requireLease();
    if(response.status===401){lockWork();return;}
    if(response.status===404){setConflict(undefined);setMessage('This conflict is no longer available to you.');return;}
    if(!response.ok)throw new Error('Conflict unavailable');
    const found:Conflict=await response.json();
    requireLease();
    if(found.id!==id || found.itemId!==item.id)throw new Error('Conflict does not match');
    return found;
  }
  async function inspect(id:string){
    setConflict(undefined);
    const found=await detail(id);
    if(found)setConflict(found);
  }
  async function sendResolution(entry:ResolutionEntry,lookup:boolean){
    if(!token || !writable)return;
    if(!lookup) {
      const {disposition:known}=await markResolution(storageKey,view,token,entry,'unknown');
      if(!maySend('resolution',known)) {
        setResolutions(await listResolutions(storageKey));setMessage(refusedSend('resolution',known));return;
      }
    }
    const response=await publishWithClaim(view,token,()=>lookup ?
      fetch('/api/operations/'+encodeURIComponent(entry.command.operationId),{headers:headers()}) :
      fetch('/api/conflicts/'+encodeURIComponent(entry.conflictId)+'/resolve',{method:'POST',
        headers:{...headers(),'Content-Type':'application/json'},body:JSON.stringify(entry.command)}));
    requireLease();
    if(response.status===401){lockWork();return;}
    if(response.status===403){
      // Refused before any receipt lookup: says nothing about whether it was resolved.
      setMessage('You are not authorized to send this now. Its outcome is unchanged.');return;
    }
    let disposition='unknown';
    if(response.ok || [409,410].includes(response.status)){
      const outcome=await response.json();
      if(outcome.operationId===entry.command.operationId)
        disposition=outcome.disposition==='expired'?'expired-unconfirmed':outcome.disposition;
    }
    if(lookup && disposition==='unknown'){
      const stored=await listResolutions(storageKey);
      setResolutions(stored);
      setMessage(absentReceipt('resolution',stored.find(item=>item.command.operationId===entry.command.operationId)?.disposition??'unknown'));
      return;
    }
    ({disposition}=await markResolution(storageKey,view,token,entry,disposition));
    setResolutions(await listResolutions(storageKey));
    if(disposition==='resolved'){
      setConflict(undefined);
      await refresh().catch(()=>{});
      const settled=await onChanged().then(()=>true,()=>false);
      setMessage(settled?'Server confirmed the resolution.':'Server confirmed the resolution. Reopen the editor to refresh the row.');
    } else setMessage('Resolution outcome: '+disposition);
  }
  async function resolve(selected:Observation){
    if(!token || !writable || !conflict?.canResolve)return;
    // Resolution is online only. Reconfirm the conflict version and take its delegated grant.
    const latest=await detail(conflict.id);
    if(!latest)return;
    if(!latest.canResolve || !latest.grant) {
      setConflict(latest);setMessage('You can no longer resolve this conflict.');return;
    }
    if(latest.version!==conflict.version || !latest.observations.some(o=>o.id===selected.id)) {
      setConflict(latest);setMessage('The conflict changed. Compare the observations again.');return;
    }
    const fresh:RecordGrant=latest.grant;
    const entry=await stageResolution(storageKey,view,token,conflict.id,{
      operationId:fresh.signature+'.'+crypto.randomUUID(),grant:fresh,version:conflict.version,selected:selected.id});
    setResolutions(await listResolutions(storageKey));
    if(entry.command.selected!==selected.id){
      setMessage('A different choice is already pending for this conflict version. Check its outcome.');return;
    }
    await sendResolution(entry,false);
  }
  const latest=shared?.rows.find(r=>r.itemId===item.id);
  const describe=(o:Observation['observation'])=>o.mode==='units'?o.loose+' units':o.cartons+' cartons + '+o.loose+' units';
  return <section aria-label="Official recording">
    {latest && <p>Shared official quantity {latest.quantity ?? 'blank'} · revision {latest.revision}</p>}
    {latest && latest.revision>item.revision && <p role="status">Changed since viewed. Review the current row before recording.</p>}
    {latest?.conflict && <p role="status" aria-label="Conflict status">Official quantity contested · conflict version {latest.conflict.version}
      <button type="button" disabled={busy} onClick={()=>void perform(()=>inspect(latest.conflict!.id))}>Inspect conflict</button></p>}
    {needsReason && <p role="alert" aria-label="Reason needed">This differs from the expected {item.expected_quantity}. Enter a variance reason to record it.</p>}
    <button type="button" disabled={busy||blocked||!writable||stale||!grant||quantity===null||quantity>2147483647||needsReason||
      entries.some(entry=>blocksNewRecord(entry.disposition))||
      Boolean(latest && latest.revision>item.revision)} onClick={()=>void perform(queue)}>Record Count</button>
    <button type="button" disabled={busy} onClick={()=>void perform(async()=>{await refresh();})}>Refresh shared count</button>
    <ul>{entries.map(({command,disposition})=><li key={command.operationId}>
      {command.mode==='units'?command.loose:command.cartons+' cartons + '+command.loose}{command.reason?' · reason: '+command.reason:''} · {disposition}
      {!['recorded','contested'].includes(disposition) && <>
        <button type="button" disabled={busy||blocked||!writable||!maySend('record',disposition)} onClick={()=>void perform(()=>deliver(command,false))}>Send recording</button>
        <button type="button" disabled={busy||blocked||!writable} onClick={()=>void perform(()=>deliver(command,true))}>Check outcome</button>
      </>}
    </li>)}</ul>
    {conflict && <section aria-label="Conflict">
      <h3>Competing observations · version {conflict.version}</h3>
      <p>Current official quantity {conflict.quantity ?? 'blank'} · revision {conflict.revision}</p>
      <ol aria-label="Observations">{conflict.observations.map(o=><li key={o.id}>
        <span>{o.observation.quantity} ({describe(o.observation)}) · based on revision {o.observation.baseRevision}
          {o.actor===actor?' · yours':''}{o.observation.reason?' · reason: '+o.observation.reason:''}</span>
        {conflict.canResolve && <button type="button" disabled={busy||blocked||!writable}
          onClick={()=>void perform(()=>resolve(o))}>Choose observation {o.observation.quantity} ({o.id})</button>}
      </li>)}</ol>
      {!conflict.canResolve && <p role="status">You can review this conflict. A delegated reviewer who did not record it must resolve it online.</p>}
      {conflict.decisions.length>0 && <p>Earlier decisions: {conflict.decisions.map(d=>'version '+d.version+' chose '+d.quantity).join('; ')}</p>}
    </section>}
    {resolutions.length>0 && <ul aria-label="Resolutions">{resolutions.map(entry=><li key={entry.command.operationId}>
      Resolution for version {entry.command.version} · {entry.disposition}{entry.superseded ? " (earlier attempt)" : ""}
      {!isSettled('resolution',entry.disposition) && !entry.superseded && <>
        <button type="button" disabled={busy||blocked||!writable||!maySend('resolution',entry.disposition)} onClick={()=>void perform(()=>sendResolution(entry,false))}>Send resolution</button>
        <button type="button" disabled={busy||blocked||!writable} onClick={()=>void perform(()=>sendResolution(entry,true))}>Check resolution outcome</button>
      </>}
    </li>)}</ul>}
    <p role="status" aria-label="Recording status">{message}</p>
  </section>;
}
