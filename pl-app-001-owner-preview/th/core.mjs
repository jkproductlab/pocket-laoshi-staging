// PL-APP-001 successor replay/session core v4 (browser-compatible, no Node APIs).
// Grouped remediation of the v3 QA candidate; frozen PL-CORE-001 7005d818 and
// all existing app/engine files are untouched. Synthetic QA only: answers are
// client-visible, formative only, never a secure exam or learner record.
//
// Invariants enforced here (not only in the UI):
// - A persistable session is explicit mode "practice", numeric fixture items
//   only, pinned edition/fixtureVersion, and a selection that exactly matches
//   an allowlisted selection (family first-8 or mixed 4+4). Diagnostics
//   (single-select) are mode "diagnostic": serialize()/saveSession() refuse
//   them, restoreSession() rejects them, and revisionQueue() is always empty
//   for them, so diagnostics can never persist, enter revision, or overwrite
//   practice progress.
// - Every session has a stable sessionId; attempts and item identities are
//   preserved across pause/resume and revision (revision is a view/filter
//   over the same session, never a replacement session).
// - revision === total attempts, always. Restore/migration reject any other
//   value (including Number.MAX_SAFE_INTEGER), and attempt() refuses to
//   mutate at the safe-integer ceiling, so no reachable state serializes to
//   a snapshot restore would refuse.
// - Position (screen/view/index/revision queue+cursor) and per-item drafts
//   are part of the snapshot, so pause/reload resumes at the exact place.
//   Drafts are explicitly synthetic-QA-only, manual-review working text;
//   submitted working is still stored as digest + manual-review status only,
//   with no automated method marks or diagnosis.
// - Type/length are validated before whitespace-blank classification, so an
//   oversized all-space string is invalid and round-trips as invalid.
// - The 262,144-char aggregate serialized budget is checked before every
//   mutation and at serialization; a rejected mutation changes nothing.
// - saveSession/resetSession are exact-snapshot compare-and-swap: the caller
//   must present the exact snapshot it last read/wrote (or null for absent).
//   Absent/deleted storage, a different session at the same revision, or any
//   other stale-tab change is a recoverable conflict, never a silent
//   overwrite/recreate. Replacing a different session additionally requires
//   explicit replaceConfirmed. Readback mismatch is reported, not retried
//   blindly. Local replay validation is integrity checking, not security.
export const SESSION_VERSION=4;
// Storage namespace is retained from v3 so there is exactly one QA slot per
// edition: a v3 payload in this slot is detected and explicitly migrated or
// replaced/reset with confirmation, never silently orphaned or overwritten.
export const QA_STORAGE_KEY_PREFIX='pocket-laoshi-staging-pl-app-001-owner-preview-v1';
export const DRAFT_STATUS='synthetic-draft-manual-review';
export const LIMITS=Object.freeze({
  maxSessionItems:64,maxAttemptsPerItem:100,maxInputChars:256,
  maxWorkingChars:10000,maxSerializedChars:262144,
});
const RESULTS=['correct','incorrect','blank','invalid'];
const FORMATS=['numeric','single-select'];
const SESSION_ID_RE=/^[A-Za-z0-9][A-Za-z0-9-]{7,63}$/;
let idCounter=0;
function fail(code,message){const e=new Error(message);e.code=code;throw e;}
const isObj=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
function exactKeys(obj,allowed,label){
  if(!isObj(obj))fail('malformed-session',label+' must be an object');
  for(const k of Object.keys(obj))if(!allowed.includes(k))fail('malformed-session',label+' unknown key: '+k);
  for(const k of allowed)if(!(k in obj))fail('malformed-session',label+' missing key: '+k);
}
const canon=v=>Array.isArray(v)?v.map(canon):isObj(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canon(v[k])])):v;
export const canonicalJson=v=>JSON.stringify(canon(v));
function digest(text){ // cyrb53, explicitly non-cryptographic working fingerprint
  let h1=0xdeadbeef,h2=0x41c6ce57;
  for(let i=0;i<text.length;i++){const c=text.charCodeAt(i);h1=Math.imul(h1^c,2654435761);h2=Math.imul(h2^c,1597334677);}
  h1=Math.imul(h1^(h1>>>16),2246822507)^Math.imul(h2^(h2>>>13),3266489909);
  h2=Math.imul(h2^(h2>>>16),2246822507)^Math.imul(h1^(h1>>>13),3266489909);
  return (h2>>>0).toString(16).padStart(8,'0')+(h1>>>0).toString(16).padStart(8,'0');
}
export function newSessionId(){
  const uuid=globalThis.crypto?.randomUUID?.();
  if(uuid)return uuid;
  idCounter++;
  return 'qa-'+Date.now().toString(36)+'-'+idCounter.toString(36)+'-'+
    Math.floor(Math.random()*0xffffffff).toString(36);
}
function checkSessionId(id){
  if(typeof id!=='string'||!SESSION_ID_RE.test(id))fail('malformed-session','sessionId malformed');
  return id;
}
export function mark(privateItem,format,input){
  if(!FORMATS.includes(format))fail('unknown-format','unknown format');
  if(!isObj(privateItem)||typeof privateItem.answer!=='string')fail('malformed-private-item','private item malformed');
  if(input===null||input===undefined)return 'blank';
  if(typeof input!=='string'||input.length>LIMITS.maxInputChars)return 'invalid';
  if(input.trim()==='')return 'blank';
  if(format==='single-select'){
    if(!Array.isArray(privateItem.optionIds)||!privateItem.optionIds.includes(input))return 'invalid';
    return input===privateItem.answer?'correct':'incorrect';
  }
  const text=input.trim();
  if(!/^-?\d+$/.test(text))return 'invalid';
  return BigInt(text)===BigInt(privateItem.answer)?'correct':'incorrect';
}
function storedAttempt(privateItem,format,input,working){
  const result=mark(privateItem,format,input);
  let base;
  if(typeof input==='string'&&input.length<=LIMITS.maxInputChars)base={input,inputKind:'string',result};
  else if(input===null||input===undefined)base={input:null,inputKind:'blank',result};
  else base={input:null,inputKind:'invalid-input',result};
  if(working!==undefined){
    if(typeof working!=='string'||working.length>LIMITS.maxWorkingChars)fail('malformed-working','working must be bounded text');
    base.workingDigest=working?digest(working):null;
    base.workingStatus=working?'manual-review':'none';
  }
  return base;
}
// Allowlisted practice selections: each family's first 8 numeric items, plus
// mixed 4+4. Diagnostics are never part of an allowlisted selection.
export function allowedSelections(fixtures){
  if(!isObj(fixtures)||!Array.isArray(fixtures.families)||fixtures.families.length!==2)
    fail('malformed-fixtures','fixtures must carry exactly two families');
  const selections=fixtures.families.map(f=>{
    if(!Array.isArray(f.items)||f.items.length<8)fail('malformed-fixtures','family items malformed');
    return {kind:'family',familyId:f.familyId,itemIds:f.items.slice(0,8).map(i=>i.publicItem.itemId)};
  });
  selections.push({kind:'mixed',familyId:null,
    itemIds:fixtures.families.flatMap(f=>f.items.slice(0,4)).map(i=>i.publicItem.itemId)});
  return selections;
}
export function selectionItems(fixtures,selection){
  const byId=new Map(fixtures.families.flatMap(f=>f.items).map(i=>[i.publicItem.itemId,i]));
  const allowed=allowedSelections(fixtures).find(s=>s.kind===selection?.kind&&s.familyId===(selection?.familyId??null));
  if(!allowed)fail('selection-not-allowlisted','selection is not allowlisted for this edition');
  return allowed.itemIds.map(id=>byId.get(id));
}
function checkSelection(selection,itemIds,allowed){
  exactKeys(selection,['kind','familyId'],'selection');
  if(!['family','mixed','diagnostic','custom'].includes(selection.kind))
    fail('malformed-session','selection kind malformed');
  if(selection.kind==='family'){
    if(typeof selection.familyId!=='string'||!selection.familyId)fail('malformed-session','family selection needs familyId');
  }else if(selection.familyId!==null)fail('malformed-session','non-family selection familyId must be null');
  if(allowed!==undefined){
    if(!Array.isArray(allowed)||!allowed.length)fail('selection-not-allowlisted','no allowlisted selections supplied');
    const match=allowed.find(s=>s.kind===selection.kind&&s.familyId===selection.familyId&&
      Array.isArray(s.itemIds)&&s.itemIds.length===itemIds.length&&s.itemIds.every((id,i)=>id===itemIds[i]));
    if(!match)fail('selection-not-allowlisted',
      'saved selection/item ids do not exactly match an allowlisted numeric selection for this edition');
  }
  return {kind:selection.kind,familyId:selection.familyId};
}
function checkPosition(position,entries){
  exactKeys(position,['screen','view','index','queue','cursor'],'position');
  const ids=new Set(entries.map(e=>e.publicItem.itemId));
  if(!['quiz','results'].includes(position.screen))fail('malformed-session','position screen malformed');
  if(!['all','revision'].includes(position.view))fail('malformed-session','position view malformed');
  if(!Number.isSafeInteger(position.index)||position.index<0||position.index>=entries.length)
    fail('malformed-session','position index malformed');
  if(!Array.isArray(position.queue)||position.queue.length>entries.length||
     new Set(position.queue).size!==position.queue.length||
     position.queue.some(id=>typeof id!=='string'||!ids.has(id)))
    fail('malformed-session','position queue malformed');
  if(!Number.isSafeInteger(position.cursor)||position.cursor<0||
     position.cursor>Math.max(0,position.queue.length-1))
    fail('malformed-session','position cursor malformed');
  if(position.view==='revision'&&!position.queue.length)
    fail('malformed-session','revision view requires a non-empty queue');
  if(position.view==='all'&&(position.queue.length||position.cursor!==0))
    fail('malformed-session','all view must carry an empty queue');
  return {screen:position.screen,view:position.view,index:position.index,queue:[...position.queue],cursor:position.cursor};
}
function checkDrafts(drafts,entries){
  if(!isObj(drafts))fail('malformed-session','drafts must be an object');
  const ids=new Set(entries.map(e=>e.publicItem.itemId));
  const out={};
  for(const [id,d] of Object.entries(drafts)){
    if(!ids.has(id))fail('malformed-session','draft for unknown item');
    exactKeys(d,['answer','working','status'],'draft');
    if(typeof d.answer!=='string'||d.answer.length>LIMITS.maxInputChars||
       typeof d.working!=='string'||d.working.length>LIMITS.maxWorkingChars)
      fail('malformed-session','draft text malformed');
    if(d.status!==DRAFT_STATUS)fail('malformed-session','draft status malformed');
    if(d.answer===''&&d.working==='')fail('malformed-session','empty draft must not be stored');
    out[id]={answer:d.answer,working:d.working,status:d.status};
  }
  return out;
}
function snapshotObject(session,overrides={}){
  return {sessionVersion:SESSION_VERSION,edition:session.edition,fixtureVersion:session.fixtureVersion,
    sessionId:session.sessionId,mode:session.mode,selection:session.selection,
    revision:overrides.revision??session.revision,position:overrides.position??session.position,
    drafts:overrides.drafts??session.drafts,
    entries:(overrides.entries??session.entries).map(e=>({publicItem:e.publicItem,attempts:e.attempts}))};
}
function serializeObject(obj){
  const text=JSON.stringify(obj);
  if(text.length>LIMITS.maxSerializedChars)fail('serialized-budget-exceeded',
    `serialized session ${text.length} exceeds aggregate budget ${LIMITS.maxSerializedChars}`);
  return text;
}
const totalAttempts=entries=>entries.reduce((n,e)=>n+e.attempts.length,0);
export function createSession({edition,fixtureVersion=1,items,sessionId,mode='practice',selection}={}){
  if(!['sg','th'].includes(edition))fail('malformed-session','edition must be sg or th');
  if(!Number.isSafeInteger(fixtureVersion)||fixtureVersion<1)fail('malformed-session','fixtureVersion malformed');
  if(!['practice','diagnostic'].includes(mode))fail('malformed-session','mode must be practice or diagnostic');
  if(!Array.isArray(items)||!items.length||items.length>LIMITS.maxSessionItems)
    fail('malformed-session','items must be a bounded non-empty array');
  const seen=new Set();
  const entries=items.map(item=>{
    if(!isObj(item)||!isObj(item.publicItem)||!isObj(item.privateItem))fail('malformed-session','fixture item malformed');
    const id=item.publicItem.itemId;
    if(typeof id!=='string'||!id||seen.has(id))fail('duplicate-item','duplicate/missing item id');
    if(item.publicItem.familyId==='sg-p6-na2-mcq-core')fail('quarantined-family','quarantined successor rejected');
    if(mode==='practice'&&item.publicItem.format!=='numeric')
      fail('diagnostic-not-persistable','practice sessions accept numeric fixture items only');
    if(mode==='diagnostic'&&item.publicItem.format!=='single-select')
      fail('malformed-session','diagnostic sessions accept single-select diagnostic items only');
    seen.add(id);
    return {publicItem:item.publicItem,privateItem:item.privateItem,attempts:[]};
  });
  const checkedSelection=checkSelection(
    selection??(mode==='diagnostic'?{kind:'diagnostic',familyId:null}:{kind:'custom',familyId:null}),
    entries.map(e=>e.publicItem.itemId));
  if(mode==='diagnostic'&&checkedSelection.kind!=='diagnostic')
    fail('malformed-session','diagnostic mode requires diagnostic selection');
  if(mode==='practice'&&checkedSelection.kind==='diagnostic')
    fail('malformed-session','practice mode cannot carry a diagnostic selection');
  const session={edition,fixtureVersion,sessionId:checkSessionId(sessionId??newSessionId()),
    mode,selection:checkedSelection,revision:0,entries,
    position:{screen:'quiz',view:'all',index:0,queue:[],cursor:0},drafts:{},
    attempt(itemId,input,options={}){
      exactKeys(options,Object.keys(options).filter(k=>k==='working'),'attempt options');
      const entry=entries.find(e=>e.publicItem.itemId===itemId);
      if(!entry)fail('unknown-item','unknown item');
      if(entry.attempts.length>=LIMITS.maxAttemptsPerItem)fail('attempt-limit','attempt limit reached');
      if(!Number.isSafeInteger(session.revision)||session.revision>=Number.MAX_SAFE_INTEGER)
        fail('revision-ceiling','revision ceiling reached; mutation refused before any change');
      const stored=storedAttempt(entry.privateItem,entry.publicItem.format,input,options.working);
      const prospective=entries.map(e=>e===entry?{...e,attempts:[...e.attempts,stored]}:e);
      const drafts={...session.drafts};delete drafts[itemId];
      if(mode==='practice')
        serializeObject(snapshotObject(session,{entries:prospective,revision:session.revision+1,drafts}));
      entry.attempts.push(stored);session.revision++;session.drafts=drafts;
      return {result:stored.result,hint:stored.result==='correct'?null:entry.privateItem.hint,
        solution:stored.result==='correct'?entry.privateItem.solution:null,
        workingStatus:stored.workingStatus??'none',automatedMethodMarks:null,diagnosis:null};
    },
    reveal(itemId){const e=entries.find(x=>x.publicItem.itemId===itemId);if(!e)fail('unknown-item','unknown item');
      return {solution:e.privateItem.solution,answer:e.privateItem.answer};},
    revisionQueue(){
      if(mode==='diagnostic')return [];
      return entries.filter(e=>e.attempts.length&&e.attempts.at(-1).result!=='correct')
        .map(e=>({itemId:e.publicItem.itemId,familyId:e.publicItem.familyId,topic:e.publicItem.topic,
          objectiveId:e.publicItem.objectiveId,lastResult:e.attempts.at(-1).result,diagnosis:null}));
    },
    outcomes(){return entries.map(e=>e.attempts.length?e.attempts.at(-1).result:'unattempted');},
    setPosition(patch){
      const next=checkPosition({...session.position,...patch},entries);
      if(mode==='practice')serializeObject(snapshotObject(session,{position:next}));
      session.position=next;return next;
    },
    setDraft(itemId,answer,working){
      if(!entries.some(e=>e.publicItem.itemId===itemId))fail('unknown-item','unknown item');
      const drafts={...session.drafts};
      if(answer===''&&working==='')delete drafts[itemId];
      else drafts[itemId]={answer,working,status:DRAFT_STATUS};
      const checked=checkDrafts(drafts,entries);
      if(mode==='practice')serializeObject(snapshotObject(session,{drafts:checked}));
      session.drafts=checked;return checked[itemId]??null;
    },
    serialize(){
      if(mode==='diagnostic')
        fail('diagnostic-not-persistable','diagnostic sessions are never serialized or saved');
      return serializeObject(snapshotObject(session));
    },
  };
  if(mode==='practice')serializeObject(snapshotObject(session));
  return session;
}
function validateAttempt(a,entry,{allowWorking=true}={}){
  const hasWorking=a.workingDigest!==undefined||a.workingStatus!==undefined;
  if(hasWorking&&!allowWorking)
    fail('ambiguous-history','ambiguous history: historical attempt carries working fields its schema never had; migration rejected');
  const allowed=hasWorking?['input','inputKind','result','workingDigest','workingStatus']:['input','inputKind','result'];
  exactKeys(a,allowed,'saved attempt');
  if(!RESULTS.includes(a.result))fail('malformed-session','saved result malformed');
  let recomputed;
  if(a.inputKind==='string'){
    if(typeof a.input!=='string'||a.input.length>LIMITS.maxInputChars)fail('malformed-session','saved input malformed');
    recomputed=mark(entry.privateItem,entry.publicItem.format,a.input);
  }else if(a.inputKind==='blank'){
    if(a.input!==null)fail('malformed-session','saved blank malformed');recomputed='blank';
  }else if(a.inputKind==='invalid-input'){
    if(a.input!==null)fail('malformed-session','saved invalid malformed');recomputed='invalid';
  }else fail('malformed-session','saved attempt kind malformed');
  if(recomputed!==a.result)fail('session-tamper','saved result does not recompute');
  if(allowed.length===5){
    if(!(a.workingDigest===null||/^[0-9a-f]{16}$/.test(a.workingDigest)))fail('malformed-session','working digest malformed');
    if(!['none','manual-review'].includes(a.workingStatus))fail('malformed-session','working status malformed');
    if((a.workingDigest===null)!==(a.workingStatus==='none'))fail('malformed-session','working fields inconsistent');
  }
  return {...a};
}
function validateSavedEntries(savedEntries,session,{allowWorking=true}={}){
  if(!Array.isArray(savedEntries)||savedEntries.length>LIMITS.maxSessionItems)
    fail('malformed-session','entries malformed');
  if(savedEntries.length!==session.entries.length)fail('session-mismatch','entry count mismatch');
  return savedEntries.map((saved,i)=>{
    exactKeys(saved,['publicItem','attempts'],'saved entry');
    const entry=session.entries[i];
    if(canonicalJson(saved.publicItem)!==canonicalJson(entry.publicItem))
      fail('session-mismatch','public item mismatch');
    if(!Array.isArray(saved.attempts)||saved.attempts.length>LIMITS.maxAttemptsPerItem)
      fail('malformed-session','attempts malformed');
    return saved.attempts.map(a=>validateAttempt(a,entry,{allowWorking}));
  });
}
function checkRevision(revision,entries){
  if(!Number.isSafeInteger(revision)||revision<0||revision>=Number.MAX_SAFE_INTEGER)
    fail('malformed-session','revision malformed or at safe-integer ceiling');
  if(revision!==totalAttempts(entries))
    fail('ambiguous-history','revision does not equal total attempts; history is ambiguous and rejected');
}
function deterministicPosition(session){
  const unattempted=session.entries.findIndex(e=>!e.attempts.length);
  if(unattempted>=0)return {screen:'quiz',view:'all',index:unattempted,queue:[],cursor:0};
  const revision=session.entries.findIndex(e=>e.attempts.at(-1).result!=='correct');
  if(revision>=0)return {screen:'quiz',view:'all',index:revision,queue:[],cursor:0};
  return {screen:'results',view:'all',index:session.entries.length-1,queue:[],cursor:0};
}
export function restoreSession(serialized,{edition,fixtureVersion=1,items,allowedSelections:allowed}={}){
  if(typeof serialized!=='string'||serialized.length>LIMITS.maxSerializedChars)
    fail('malformed-session','serialized session must be bounded text');
  let parsed;try{parsed=JSON.parse(serialized);}catch{fail('malformed-session','serialized session is not JSON');}
  exactKeys(parsed,['sessionVersion','edition','fixtureVersion','sessionId','mode','selection',
    'revision','position','drafts','entries'],'serialized session');
  if(parsed.sessionVersion!==SESSION_VERSION)fail('unsupported-session-version',
    'session version '+String(parsed.sessionVersion)+' requires explicit migration; historical data is not reinterpreted');
  if(parsed.edition!==edition||parsed.fixtureVersion!==fixtureVersion)fail('session-mismatch','edition/fixture mismatch');
  if(parsed.mode!=='practice')
    fail('diagnostic-not-persistable','only explicit practice sessions can be restored; diagnostics never persist');
  checkSessionId(parsed.sessionId);
  if(!Array.isArray(items)||!items.length)fail('malformed-session','allowlisted items are required to restore');
  const savedIds=Array.isArray(parsed.entries)?parsed.entries.map(e=>e?.publicItem?.itemId):[];
  const selection=checkSelection(parsed.selection,savedIds,allowed);
  const itemIds=items.map(i=>i?.publicItem?.itemId);
  if(itemIds.length!==savedIds.length||itemIds.some((id,i)=>id!==savedIds[i]))
    fail('session-mismatch','restore items do not match the saved allowlisted selection');
  const session=createSession({edition,fixtureVersion,items,sessionId:parsed.sessionId,mode:'practice',selection});
  const attempts=validateSavedEntries(parsed.entries,session);
  attempts.forEach((list,i)=>{session.entries[i].attempts=list;});
  checkRevision(parsed.revision,session.entries);
  session.revision=parsed.revision;
  session.position=checkPosition(parsed.position,session.entries);
  session.drafts=checkDrafts(parsed.drafts,session.entries);
  serializeObject(snapshotObject(session));
  return session;
}
// Explicit v2 -> v4 migration for SYNTHETIC QA data only. The actual v2
// adapter schema is exactly {adapterVersion:2, entries:[{publicItem,
// attempts:[{input,inputKind,result}]}]} — no edition, revision, working,
// position or draft fields. Anything else (working fields, diagnostic or
// subset selections, duplicate/ambiguous history, oversized aggregate) is
// rejected. The aggregate v4 budget is validated on the prospective snapshot
// before any usable session is returned. No real/learner data is migrated:
// the app exposes no v2 migration path at all.
export function migrateV2Session(serialized,{edition,fixtureVersion=1,items,selection,sessionId,allowedSelections:allowed}={}){
  if(typeof serialized!=='string'||serialized.length>1048576)fail('malformed-session','v2 snapshot too large');
  let p;try{p=JSON.parse(serialized);}catch{fail('malformed-session','v2 snapshot is not JSON');}
  exactKeys(p,['adapterVersion','entries'],'v2 session');
  if(p.adapterVersion!==2||!Array.isArray(p.entries))fail('unsupported-session-version','not a v2 session');
  if(!Array.isArray(items)||!items.length)fail('malformed-session','allowlisted items are required to migrate');
  const savedIds=p.entries.map(e=>e?.publicItem?.itemId);
  const checked=checkSelection(selection,savedIds,allowed);
  const itemIds=items.map(i=>i?.publicItem?.itemId);
  if(itemIds.length!==savedIds.length||itemIds.some((id,i)=>id!==savedIds[i]))
    fail('session-mismatch','migration items do not match the saved allowlisted selection');
  const probe=createSession({edition,fixtureVersion,items,sessionId:checkSessionId(sessionId??newSessionId()),
    mode:'practice',selection:checked});
  const attempts=validateSavedEntries(p.entries,probe,{allowWorking:false});
  const entries=probe.entries.map((e,i)=>({...e,attempts:attempts[i]}));
  const revision=totalAttempts(entries);
  checkRevision(revision,entries);
  serializeObject(snapshotObject(probe,{entries,revision})); // budget before usable state
  attempts.forEach((list,i)=>{probe.entries[i].attempts=list;});
  probe.revision=revision;
  probe.position=deterministicPosition(probe);
  return probe;
}
// Explicit v3 -> v4 migration for a synthetic QA payload already in the QA
// storage slot. v3 had no mode/selection/position/drafts, so the selection
// must be inferred unambiguously from an exact allowlisted numeric item-id
// sequence (an diagnostic/subset v3 payload is rejected, never reinterpreted), and
// revision must equal total attempts. Position is deterministic: first
// unattempted item, else first revision item, else results.
export function migrateV3Session(serialized,{edition,fixtureVersion=1,fixtures,sessionId}={}){
  if(typeof serialized!=='string'||serialized.length>LIMITS.maxSerializedChars)
    fail('malformed-session','v3 snapshot must be bounded text');
  let p;try{p=JSON.parse(serialized);}catch{fail('malformed-session','v3 snapshot is not JSON');}
  exactKeys(p,['sessionVersion','edition','fixtureVersion','revision','entries'],'v3 session');
  if(p.sessionVersion!==3)fail('unsupported-session-version','not a v3 session');
  if(p.edition!==edition||p.fixtureVersion!==fixtureVersion)fail('session-mismatch','edition/fixture mismatch');
  if(!Array.isArray(p.entries))fail('malformed-session','v3 entries malformed');
  const savedIds=p.entries.map(e=>e?.publicItem?.itemId);
  const match=allowedSelections(fixtures).find(s=>s.itemIds.length===savedIds.length&&
    s.itemIds.every((id,i)=>id===savedIds[i]));
  if(!match)fail('selection-not-allowlisted',
    'v3 payload is not an exact allowlisted numeric selection (diagnostic/subset payloads are rejected)');
  const selection={kind:match.kind,familyId:match.familyId};
  const items=selectionItems(fixtures,selection);
  const probe=createSession({edition,fixtureVersion,items,sessionId:checkSessionId(sessionId??newSessionId()),
    mode:'practice',selection});
  const attempts=validateSavedEntries(p.entries,probe);
  const entries=probe.entries.map((e,i)=>({...e,attempts:attempts[i]}));
  checkRevision(p.revision,entries);
  serializeObject(snapshotObject(probe,{entries,revision:p.revision})); // budget before usable state
  attempts.forEach((list,i)=>{probe.entries[i].attempts=list;});
  probe.revision=p.revision;
  probe.position=deterministicPosition(probe);
  return probe;
}
export function peekSavedSession(serialized){
  if(typeof serialized!=='string')return null;
  try{const p=JSON.parse(serialized);
    return {sessionVersion:p.sessionVersion??null,sessionId:typeof p.sessionId==='string'?p.sessionId:null,
      mode:typeof p.mode==='string'?p.mode:null,revision:Number.isSafeInteger(p.revision)?p.revision:null};
  }catch{return null;}
}
// Exact-snapshot compare-and-swap save. expectedSnapshot is the exact string
// last read/written by this tab, or null when storage was absent. Any other
// current value — deleted, replaced, same-revision-different-session, or
// corrupt — is a recoverable conflict and nothing is written.
export function saveSession(storage,key,session,{expectedSnapshot,replaceConfirmed=false}={}){
  if(session?.mode==='diagnostic')
    return {ok:false,code:'diagnostic-not-persistable',recoverable:false,snapshot:null,
      error:'Diagnostic sessions are never saved.'};
  let snapshot;
  try{snapshot=session.serialize();}catch(e){
    return {ok:false,code:e.code||'serialize-failed',recoverable:true,snapshot:null,error:String(e?.message||e)};}
  if(expectedSnapshot!==null&&typeof expectedSnapshot!=='string')
    return {ok:false,code:'expected-snapshot-required',recoverable:true,snapshot,
      error:'Save refused: caller must present the exact expected snapshot (or null for absent).'};
  let before;
  try{before=storage.getItem(key);}catch(e){
    return {ok:false,code:'storage-unavailable',recoverable:true,snapshot,error:String(e?.message||e)};}
  if(before!==expectedSnapshot)
    return {ok:false,code:'storage-conflict',recoverable:true,snapshot,observed:before,
      error:before===null?'Saved QA session was deleted elsewhere; nothing was recreated.'
        :'Saved QA session changed elsewhere; in-memory session retained, nothing overwritten.'};
  if(before!==null&&!replaceConfirmed){
    const peek=peekSavedSession(before);
    if(!peek||peek.sessionId!==session.sessionId)
      return {ok:false,code:'storage-conflict',recoverable:true,snapshot,observed:before,
        error:'Saved QA session belongs to a different session; explicit replace confirmation is required.'};
  }
  try{
    storage.setItem(key,snapshot);
    const readback=storage.getItem(key);
    if(readback!==snapshot)
      return {ok:false,code:'storage-readback-mismatch',recoverable:true,snapshot,observed:readback,
        error:'Save readback did not match; the observed value was left untouched for explicit recovery.'};
    return {ok:true,revision:session.revision,sessionId:session.sessionId,snapshot,bytes:snapshot.length};
  }catch(e){
    return {ok:false,code:'storage-write-failed',recoverable:true,snapshot,error:String(e?.message||e)};
  }
}
// Exact-snapshot compare-and-swap reset with readback verification. A reset
// that cannot be verified is a failure, never reported as success.
export function resetSession(storage,key,{expectedSnapshot}={}){
  if(expectedSnapshot!==null&&typeof expectedSnapshot!=='string')
    return {ok:false,code:'expected-snapshot-required',recoverable:true,
      error:'Reset refused: caller must present the exact expected snapshot (or null for absent).'};
  let before;
  try{before=storage.getItem(key);}catch(e){
    return {ok:false,code:'storage-unavailable',recoverable:true,error:String(e?.message||e)};}
  if(before!==expectedSnapshot)
    return {ok:false,code:'storage-conflict',recoverable:true,observed:before,
      error:'Saved QA session changed elsewhere; nothing was deleted.'};
  if(before===null)return {ok:true,alreadyAbsent:true};
  try{
    storage.removeItem(key);
    const readback=storage.getItem(key);
    if(readback!==null)
      return {ok:false,code:'storage-readback-mismatch',recoverable:true,observed:readback,
        error:'Reset could not be verified; the saved QA session is still present.'};
    return {ok:true,alreadyAbsent:false};
  }catch(e){
    return {ok:false,code:'storage-write-failed',recoverable:true,error:String(e?.message||e)};
  }
}
export function isLocalQaEnabled(locationLike){
  const params=new URLSearchParams(locationLike?.search??'');
  return params.get('qa')==='pl-app-001'&&locationLike?.protocol==='https:'&&
    locationLike?.hostname==='jkproductlab.github.io'&&
    /^\/pocket-laoshi-staging\/pl-app-001-owner-preview\/(sg|th)\//.test(locationLike?.pathname??'');
}
