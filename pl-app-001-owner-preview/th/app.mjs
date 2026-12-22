import {FIXTURES} from './fixtures.mjs';
import {EDITION} from './edition.mjs';
import {QA_STORAGE_KEY_PREFIX,allowedSelections,selectionItems,createSession,restoreSession,
  migrateV3Session,saveSession,resetSession,peekSavedSession,isLocalQaEnabled} from './core.mjs';

const $=id=>document.getElementById(id);
const key=`${QA_STORAGE_KEY_PREFIX}:${EDITION.code}`;
let lang=EDITION.code==='th'?'th':'en';
let practice=null; // {session, expectedSnapshot} — the one persistable session
let diag=null;     // {session} — diagnostics, memory only, never saved
let mode='home';   // 'home' | 'practice' | 'diagnostic'
let selectedOption=null,lastFeedback=null,pendingReplace=null,pendingResetSnapshot;
let savedInfo={status:'absent'};
const FAMILY_LABELS={
  'p6-percentage-change':{en:'Percentage change',th:'การเปลี่ยนแปลงร้อยละ'},
  'sg-p6-algebra-core':{en:'Algebra',th:'พีชคณิต'},
  'th-p3-money':{en:'Money',th:'เงิน'},
  'th-p3-time-core':{en:'Time',th:'เวลา'},
};
const UNIT_LABELS={number:{en:'number',th:'ตัวเลข'},SGD:{en:'SGD (Singapore dollars)',th:'ดอลลาร์สิงคโปร์ (SGD)'},
  THB:{en:'THB (Thai baht)',th:'บาท (THB)'},minute:{en:'minutes',th:'นาที'}};
const copy={
 en:{boundary:'QA synthetic fixture only. Answers are client-visible and formative only — not a secure exam, curriculum certification, pilot or learner record. Existing Pocket LaoShi progress/cache/exams are untouched. Drafts and saved progress are synthetic QA data only; working is manual-review only with no automatic method marks.',
 home:'Choose fixture practice',family:'Topic / family',language:'Language',start:'Start 8 questions',
 resume:'Resume saved QA session',resumeMigrate:'Migrate and resume saved QA session (v3 to v4)',
 diag:'Technical diagnostics only (never saved)',reset:'Reset saved QA session',
 answer:'Final answer (plain integer, no unit)',working:'Working (manual review only; no automatic method marks)',
 check:'Check answer',hint:'Show hint',solution:'Show solution',pause:'Pause & save',
 diagPause:'Leave diagnostics (not saved)',retry:'Retry this question',next:'Next question',
 reviewBtn:'Review results',exitRevision:'Exit revision view',
 correct:'Correct',incorrect:'Not correct — review the hint and try again',
 blank:'Submitted blank — no answer given',invalid:'Answer format not accepted — use a plain integer with no unit, comma, decimal or currency symbol',
 unattempted:'Not attempted yet',hintLabel:'Hint',solutionLabel:'Solution',attemptsLabel:'attempt(s)',
 solutionHidden:'Solution hidden until this question is attempted.',
 saved:'QA session saved locally.',paused:'Paused and saved. Resume from QA home at the exact question.',
 resumed:'Saved QA session resumed at the exact saved position.',
 migrated:'Saved v3 QA session migrated to v4 and resumed. Attempts were preserved.',
 saveFail:'Could not save the QA session. Keep this page open and use the recovery options below.',
 conflict:'Save conflict: the saved QA session changed in another tab. Nothing was overwritten; your in-memory session is retained.',
 deletedConflict:'Save conflict: the saved QA session was deleted elsewhere. Nothing was recreated automatically.',
 readbackFail:'Save could not be verified by readback. The observed saved value was left untouched; use the recovery options below.',
 recoveryTitle:'Save recovery — choose explicitly. Nothing is overwritten or deleted until you choose.',
 recoveryRetry:'Retry save',recoveryLoad:'Load the saved version (discard my unsaved changes)',
 recoveryReplace:'Replace saved version with mine',exportSummary:'Recoverable snapshot (copy before closing)',
 replaceSaved:'A saved QA session already exists. Starting a new practice will replace it only if you confirm. Cancel keeps the saved session untouched.',
 replaceUnsaved:'You have unsaved QA changes in this tab. Starting a new practice will discard them only if you confirm.',
 replaceChanged:'The saved QA session changed while this prompt was open. Review and confirm again; nothing was replaced.',
 replaceYes:'Replace and start new practice',cancel:'Cancel',
 resetText:'Delete only this saved PL-APP-001 QA session? Existing Pocket LaoShi progress is untouched.',
 resetYes:'Delete saved QA session',resetDone:'Saved QA session deleted and verified absent.',
 resetFail:'Reset failed and could not be verified. The saved QA session may still exist; resume availability below is accurate.',
 resetConflict:'Reset stopped: the saved QA session changed in another tab. Nothing was deleted. Press reset again to review the current saved session.',
 restoreFail:'Saved QA session could not be restored and was left untouched. You can reset it or explicitly replace it by starting new practice.',
 unreadableSaved:'A saved QA session exists but cannot be restored (unsupported or damaged). It was left untouched; reset it or explicitly replace it by starting new practice.',
 storageUnavailable:'Local storage is unavailable in this browser context; QA progress cannot be saved or resumed.',
 results:'QA practice review',revision:'Revision queue',revise:'Retry revision items in this same session',
 back:'Back to QA home',mixed:'Mixed fixture practice',unit:'Accepted answer unit',objective:'Objective (provisional QA)',
 continueUnattempted:'Continue with unattempted questions',
 revisionEmpty:'No revision items. Unattempted questions are listed separately above, not as revision.',
 revisionNote:'Revision is a view over this same session: original attempts and item identities are preserved, and new attempts are added to the same history.',
 diagRevisionNote:'Diagnostics are technical only: they are never saved and never enter the revision queue or practice progress.',
 diagLeft:'Diagnostics closed. Nothing was saved; saved practice progress is unchanged.',
 questionOf:'Question {n} of {total}',revisionOf:'Revision item {n} of {total}',
 allView:'All questions',revisionView:'Revision view',diagStatus:'DIAGNOSTICS (not saved)',
 scoreCorrect:'correct',draftSaved:'Draft saved locally for this question (synthetic QA only; working is manual-review only).',
 draftUnsaved:'Draft is NOT saved. Keep this page open or use save recovery; working is manual-review only.',
 draftDiag:'Diagnostic draft is kept in memory only and is never saved.',
 draftNone:'No draft for this question. Drafts are synthetic-QA-only; submitted working is manual-review only.',
 qLang:'Question language: English.',qLangThai:'Question, hint and solution are in Thai (ไทย); only the interface language changed.'},
 th:{boundary:'แบบฝึกหัดสังเคราะห์สำหรับ QA เท่านั้น คำตอบมองเห็นได้ในเครื่องและใช้เพื่อการฝึกเท่านั้น ไม่ใช่ข้อสอบที่ปลอดภัย การรับรองหลักสูตร การทดลองใช้ หรือบันทึกของผู้เรียน ข้อมูลเดิมของ Pocket LaoShi ไม่ถูกแตะต้อง แบบร่างและความคืบหน้าที่บันทึกเป็นข้อมูล QA สังเคราะห์เท่านั้น วิธีทำตรวจด้วยคนเท่านั้น ไม่มีคะแนนวิธีทำอัตโนมัติ',
 home:'เลือกแบบฝึกหัด QA',family:'หัวข้อ / ชุดโจทย์',language:'ภาษา / Language',start:'เริ่ม 8 ข้อ',
 resume:'ทำต่อจากที่บันทึกไว้',resumeMigrate:'ย้ายข้อมูลและทำต่อจากที่บันทึกไว้ (v3 เป็น v4)',
 diag:'สำหรับตรวจเทคนิคเท่านั้น (ไม่บันทึก)',reset:'ล้างเซสชัน QA ที่บันทึกไว้',
 answer:'คำตอบสุดท้าย (จำนวนเต็ม ไม่มีหน่วย)',working:'วิธีทำ (ตรวจด้วยคนเท่านั้น ไม่มีคะแนนวิธีทำอัตโนมัติ)',
 check:'ตรวจคำตอบ',hint:'ดูคำใบ้',solution:'ดูเฉลย',pause:'หยุดและบันทึก',
 diagPause:'ออกจากโหมดตรวจเทคนิค (ไม่บันทึก)',retry:'ลองข้อนี้อีกครั้ง',next:'ข้อถัดไป',
 reviewBtn:'ดูสรุปผล',exitRevision:'ออกจากมุมมองทบทวน',
 correct:'ถูกต้อง',incorrect:'ยังไม่ถูก ลองดูคำใบ้แล้วทำอีกครั้ง',
 blank:'ส่งคำตอบว่าง — ไม่ได้ใส่คำตอบ',invalid:'รูปแบบคำตอบไม่ถูกต้อง ใส่จำนวนเต็ม ไม่มีหน่วย เครื่องหมายจุลภาค ทศนิยม หรือสัญลักษณ์เงิน',
 unattempted:'ยังไม่ได้ทำข้อนี้',hintLabel:'คำใบ้',solutionLabel:'เฉลย',attemptsLabel:'ครั้งที่ทำ',
 solutionHidden:'เฉลยจะแสดงหลังจากทำข้อนี้แล้ว',
 saved:'บันทึกเซสชัน QA ในเครื่องแล้ว',paused:'หยุดและบันทึกแล้ว ทำต่อจากหน้า QA ได้ที่ข้อเดิมพอดี',
 resumed:'ทำต่อจากเซสชัน QA ที่บันทึกไว้ที่ตำแหน่งเดิมพอดี',
 migrated:'ย้ายเซสชัน QA v3 เป็น v4 และทำต่อแล้ว ประวัติการทำถูกเก็บไว้ครบ',
 saveFail:'บันทึกเซสชัน QA ไม่ได้ กรุณาเปิดหน้านี้ไว้และใช้ตัวเลือกกู้คืนด้านล่าง',
 conflict:'บันทึกชนกัน: เซสชัน QA ที่บันทึกไว้เปลี่ยนในแท็บอื่น ไม่มีการเขียนทับ เซสชันในหน่วยความจำของคุณยังอยู่',
 deletedConflict:'บันทึกชนกัน: เซสชัน QA ที่บันทึกไว้ถูกลบจากที่อื่น ระบบไม่ได้สร้างใหม่โดยอัตโนมัติ',
 readbackFail:'ตรวจสอบการบันทึกด้วยการอ่านกลับไม่ได้ ค่าที่บันทึกไว้ถูกปล่อยไว้ไม่แตะต้อง ใช้ตัวเลือกกู้คืนด้านล่าง',
 recoveryTitle:'กู้คืนการบันทึก — เลือกอย่างชัดเจน จะไม่มีการเขียนทับหรือลบจนกว่าคุณจะเลือก',
 recoveryRetry:'ลองบันทึกอีกครั้ง',recoveryLoad:'โหลดเวอร์ชันที่บันทึกไว้ (ทิ้งการเปลี่ยนแปลงที่ยังไม่บันทึกของฉัน)',
 recoveryReplace:'แทนที่เวอร์ชันที่บันทึกไว้ด้วยของฉัน',exportSummary:'ข้อมูลสำรองสำหรับกู้คืน (คัดลอกก่อนปิด)',
 replaceSaved:'มีเซสชัน QA ที่บันทึกไว้อยู่แล้ว การเริ่มแบบฝึกหัดใหม่จะแทนที่เมื่อคุณยืนยันเท่านั้น ยกเลิกจะเก็บเซสชันที่บันทึกไว้ไม่แตะต้อง',
 replaceUnsaved:'คุณมีการเปลี่ยนแปลง QA ที่ยังไม่บันทึกในแท็บนี้ การเริ่มแบบฝึกหัดใหม่จะทิ้งการเปลี่ยนแปลงเมื่อคุณยืนยันเท่านั้น',
 replaceChanged:'เซสชัน QA ที่บันทึกไว้เปลี่ยนระหว่างที่ข้อความนี้เปิดอยู่ กรุณาตรวจและยืนยันอีกครั้ง ยังไม่มีการแทนที่',
 replaceYes:'แทนที่และเริ่มแบบฝึกหัดใหม่',cancel:'ยกเลิก',
 resetText:'ลบเฉพาะเซสชัน QA PL-APP-001 ที่บันทึกไว้นี้หรือไม่ ข้อมูลเดิมของ Pocket LaoShi ไม่ถูกแตะต้อง',
 resetYes:'ลบเซสชัน QA ที่บันทึกไว้',resetDone:'ลบเซสชัน QA ที่บันทึกไว้และตรวจสอบแล้วว่าไม่มีอยู่',
 resetFail:'ล้างข้อมูลไม่สำเร็จและตรวจสอบไม่ได้ เซสชัน QA ที่บันทึกไว้อาจยังอยู่ สถานะปุ่มทำต่อด้านล่างถูกต้องตามจริง',
 resetConflict:'หยุดการล้างข้อมูล: เซสชัน QA ที่บันทึกไว้เปลี่ยนในแท็บอื่น ไม่มีการลบ กดล้างข้อมูลอีกครั้งเพื่อตรวจเซสชันปัจจุบัน',
 restoreFail:'กู้คืนเซสชัน QA ที่บันทึกไว้ไม่ได้และถูกปล่อยไว้ไม่แตะต้อง คุณสามารถล้างข้อมูลหรือแทนที่อย่างชัดเจนโดยเริ่มแบบฝึกหัดใหม่',
 unreadableSaved:'มีเซสชัน QA ที่บันทึกไว้แต่กู้คืนไม่ได้ (ไม่รองรับหรือเสียหาย) ถูกปล่อยไว้ไม่แตะต้อง ล้างข้อมูลหรือแทนที่อย่างชัดเจนโดยเริ่มแบบฝึกหัดใหม่',
 storageUnavailable:'พื้นที่เก็บข้อมูลในเครื่องใช้ไม่ได้ในเบราว์เซอร์นี้ บันทึกหรือทำต่อความคืบหน้า QA ไม่ได้',
 results:'สรุปแบบฝึกหัด QA',revision:'รายการทบทวน',revise:'ลองทำข้อทบทวนในเซสชันเดิมนี้',
 back:'กลับหน้า QA',mixed:'แบบฝึกหัดผสม QA',unit:'หน่วยของคำตอบ',objective:'จุดประสงค์ (QA ชั่วคราว)',
 continueUnattempted:'ทำข้อที่ยังไม่ได้ทำต่อ',
 revisionEmpty:'ไม่มีข้อทบทวน ข้อที่ยังไม่ได้ทำแสดงแยกด้านบน ไม่นับเป็นข้อทบทวน',
 revisionNote:'การทบทวนเป็นมุมมองของเซสชันเดิมนี้ ประวัติการทำเดิมและตัวตนของโจทย์ถูกเก็บไว้ และการทำครั้งใหม่จะเพิ่มในประวัติเดิม',
 diagRevisionNote:'โหมดตรวจเทคนิคใช้ตรวจเทคนิคเท่านั้น ไม่บันทึกและไม่เข้ารายการทบทวนหรือความคืบหน้าแบบฝึกหัด',
 diagLeft:'ปิดโหมดตรวจเทคนิคแล้ว ไม่มีการบันทึก ความคืบหน้าแบบฝึกหัดที่บันทึกไว้ไม่เปลี่ยน',
 questionOf:'ข้อ {n} จาก {total}',revisionOf:'ข้อทบทวน {n} จาก {total}',
 allView:'ทุกข้อ',revisionView:'มุมมองทบทวน',diagStatus:'ตรวจเทคนิค (ไม่บันทึก)',
 scoreCorrect:'ถูก',draftSaved:'บันทึกแบบร่างของข้อนี้ในเครื่องแล้ว (QA สังเคราะห์เท่านั้น วิธีทำตรวจด้วยคนเท่านั้น)',
 draftUnsaved:'แบบร่างยังไม่ได้บันทึก กรุณาเปิดหน้านี้ไว้หรือใช้การกู้คืนการบันทึก วิธีทำตรวจด้วยคนเท่านั้น',
 draftDiag:'แบบร่างโหมดตรวจเทคนิคอยู่ในหน่วยความจำเท่านั้นและไม่บันทึก',
 draftNone:'ไม่มีแบบร่างของข้อนี้ แบบร่างเป็น QA สังเคราะห์เท่านั้น วิธีทำที่ส่งตรวจด้วยคนเท่านั้น',
 qLang:'ภาษาของโจทย์: ไทย',qLangThai:'โจทย์ คำใบ้ และเฉลยเป็นภาษาไทย เปลี่ยนเฉพาะภาษาของหน้าจอเท่านั้น'},
};
const t=k=>copy[lang][k]||copy.en[k]||k;
const fmt=(k,vals)=>Object.entries(vals).reduce((s,[a,b])=>s.replace('{'+a+'}',String(b)),t(k));
const familyLabel=id=>FAMILY_LABELS[id]?.[lang]||id;
const unitLabel=u=>UNIT_LABELS[u]?.[lang]||u;
const questionLangLabel=()=>EDITION.code==='th'?t('qLangThai'):t('qLang');
function show(id){for(const x of ['home','quiz','results'])$(x).hidden=x!==id;}
function setStatus(text){$('storage-status').textContent=text;}
function current(){return mode==='diagnostic'?diag?.session:practice?.session;}
function readStorage(){
  try{return {ok:true,snapshot:localStorage.getItem(key)};}
  catch(e){return {ok:false,snapshot:null,error:String(e?.message||e)};}
}
function restoreFromSnapshot(snapshot){
  const peek=peekSavedSession(snapshot);
  if(peek?.sessionVersion===3){
    const session=migrateV3Session(snapshot,{edition:EDITION.code,fixtureVersion:FIXTURES.fixtureVersion,fixtures:FIXTURES});
    return {session,migrated:true};
  }
  const parsed=JSON.parse(snapshot);
  const items=selectionItems(FIXTURES,parsed.selection);
  const session=restoreSession(snapshot,{edition:EDITION.code,fixtureVersion:FIXTURES.fixtureVersion,
    items,allowedSelections:allowedSelections(FIXTURES)});
  return {session,migrated:false};
}
function refreshSaved({announceUnreadable=false}={}){
  const read=readStorage();
  if(!read.ok){savedInfo={status:'unavailable'};$('resume').hidden=true;$('reset').hidden=false;
    if(announceUnreadable)setStatus(t('storageUnavailable'));return savedInfo;}
  if(read.snapshot===null){savedInfo={status:'absent'};$('resume').hidden=true;$('reset').hidden=true;return savedInfo;}
  try{
    const {migrated}=restoreFromSnapshot(read.snapshot);
    savedInfo={status:migrated?'migratable':'valid',snapshot:read.snapshot};
    $('resume').hidden=false;$('resume').textContent=migrated?t('resumeMigrate'):t('resume');
    $('reset').hidden=false;
  }catch{
    savedInfo={status:'invalid',snapshot:read.snapshot};
    $('resume').hidden=true;$('reset').hidden=false;
    if(announceUnreadable)setStatus(t('unreadableSaved'));
  }
  return savedInfo;
}
function showRecovery(result){
  $('recovery-title').textContent=t('recoveryTitle');
  $('recovery-retry').textContent=t('recoveryRetry');
  $('recovery-load').textContent=t('recoveryLoad');
  $('recovery-replace').textContent=t('recoveryReplace');
  $('export-summary').textContent=t('exportSummary');
  $('export').value=result.snapshot??'';
  $('recovery').hidden=false;
}
function hideRecovery(){$('recovery').hidden=true;$('export').value='';}
function persist({replaceConfirmed=false,focusRecovery=false,announceSaved=true}={}){
  if(mode==='diagnostic'||!practice)return true;
  const r=saveSession(localStorage,key,practice.session,
    {expectedSnapshot:practice.expectedSnapshot,replaceConfirmed});
  if(r.ok){practice.expectedSnapshot=r.snapshot;hideRecovery();
    if(announceSaved)setStatus(t('saved'));return true;}
  setStatus((r.code==='storage-conflict'?(r.observed===null?t('deletedConflict'):t('conflict'))
    :r.code==='storage-readback-mismatch'?t('readbackFail'):t('saveFail'))+' ('+r.code+')');
  showRecovery(r);
  if(focusRecovery)$('recovery-retry').focus();
  return false;
}
function localize(){
  document.documentElement.lang=lang;
  $('boundary').textContent=t('boundary');$('home-title').textContent=t('home');
  $('family-label').textContent=t('family');$('language-label').textContent=t('language');
  $('start').textContent=t('start');$('diagnostics').textContent=t('diag');
  $('reset').textContent=t('reset');$('answer-label').textContent=t('answer');
  $('working-label').textContent=t('working');$('check').textContent=t('check');
  $('hint').textContent=t('hint');$('solution').textContent=t('solution');
  $('retry').textContent=t('retry');$('results-title').textContent=t('results');
  $('revision-title').textContent=t('revision');$('revise').textContent=t('revise');
  $('back').textContent=t('back');$('continue-unattempted').textContent=t('continueUnattempted');
  $('review').textContent=t('reviewBtn');$('exit-revision').textContent=t('exitRevision');
  $('replace-cancel').textContent=t('cancel');$('replace-yes').textContent=t('replaceYes');
  $('reset-cancel').textContent=t('cancel');$('reset-yes').textContent=t('resetYes');
  $('reset-text').textContent=t('resetText');
  const fam=$('family'),value=fam.value;
  fam.replaceChildren();
  const mixed=document.createElement('option');mixed.value='mixed';mixed.textContent=t('mixed');fam.append(mixed);
  for(const f of FIXTURES.families){const o=document.createElement('option');o.value=f.familyId;
    o.textContent=`${familyLabel(f.familyId)} — ${f.familyId} (${unitLabel(f.unit)})`;fam.append(o);}
  fam.value=value||'mixed';
  refreshSaved();
}
function currentEntry(session){
  const p=session.position;
  if(p.view==='revision'){
    const id=p.queue[p.cursor];
    return session.entries.find(e=>e.publicItem.itemId===id);
  }
  return session.entries[p.index];
}
function feedbackText(){
  if(!lastFeedback)return '';
  const langNote=EDITION.code==='th'&&lang==='en'?' (ไทย)':'';
  if(lastFeedback.kind==='hint')return `${t('hintLabel')}${langNote}: ${lastFeedback.hint}`;
  if(lastFeedback.kind==='solution')return `${t('solutionLabel')}${langNote}: ${lastFeedback.solution}`;
  let text=t(lastFeedback.result);
  if(lastFeedback.hint)text+=`\n${t('hintLabel')}${langNote}: ${lastFeedback.hint}`;
  if(lastFeedback.solution)text+=`\n${t('solutionLabel')}${langNote}: ${lastFeedback.solution}`;
  return text;
}
function render(focus='question'){
  const session=current(),p=session.position,e=currentEntry(session),pub=e.publicItem;
  show('quiz');
  const progress=p.view==='revision'
    ?fmt('revisionOf',{n:p.cursor+1,total:p.queue.length})
    :fmt('questionOf',{n:p.index+1,total:session.entries.length});
  $('status').textContent=`${mode==='diagnostic'?t('diagStatus')+' · ':''}${progress} · `+
    `${p.view==='revision'?t('revisionView'):t('allView')} · ${familyLabel(pub.familyId)} · ${pub.familyId}`;
  $('question-lang').textContent=questionLangLabel();
  $('question').textContent=pub.stem;
  $('unit').textContent=`${t('unit')}: ${unitLabel(pub.unit)} · ${t('objective')}: ${pub.objectiveId}`;
  const draft=session.drafts[pub.itemId];
  $('answer').value=draft?.answer??'';$('working').value=draft?.working??'';
  selectedOption=null;
  $('draft-status').textContent=mode==='diagnostic'?(draft?t('draftDiag'):t('draftNone'))
    :(draft?t('draftSaved'):t('draftNone'));
  $('pause').textContent=mode==='diagnostic'?t('diagPause'):t('pause');
  $('exit-revision').hidden=!(mode==='practice'&&p.view==='revision');
  const opts=$('options');opts.replaceChildren();
  $('numeric').hidden=pub.format!=='numeric';opts.hidden=pub.format==='numeric';
  if(pub.format!=='numeric')for(const o of pub.options){
    const b=document.createElement('button');b.type='button';b.className='secondary';
    b.textContent=o.text??o.label??o.value??o.id;
    b.setAttribute('aria-pressed','false');
    b.onclick=()=>{selectedOption=o.id;for(const x of opts.children)x.setAttribute('aria-pressed',String(x===b));};
    opts.append(b);
  }
  const fb=$('feedback');
  if(lastFeedback&&lastFeedback.itemId===pub.itemId){
    fb.className=lastFeedback.kind==='attempt'?lastFeedback.result:'';
    fb.textContent=feedbackText();
    $('retry').hidden=!(lastFeedback.kind==='attempt'&&lastFeedback.result!=='correct');
    $('next').hidden=lastFeedback.kind!=='attempt';
    const last=p.view==='revision'?p.cursor>=p.queue.length-1:p.index>=session.entries.length-1;
    $('next').textContent=last?t('results'):t('next');
  }else{
    lastFeedback=null;fb.className='';
    fb.textContent=e.attempts.length
      ?`${t(e.attempts.at(-1).result)} · ${e.attempts.length} ${t('attemptsLabel')}`:'';
    $('retry').hidden=true;$('next').hidden=true;
  }
  if(focus==='answer'&&pub.format==='numeric')$('answer').focus();
  else if(focus!=='none')$('question').focus();
}
function results(){
  const session=current();
  if(mode==='practice'){
    session.setPosition({screen:'results',view:'all',queue:[],cursor:0});
    persist();
  }
  show('results');
  const outcomes=session.outcomes();
  $('score').textContent=`${outcomes.filter(x=>x==='correct').length} / ${outcomes.length} ${t('scoreCorrect')} · `+
    ['incorrect','blank','invalid','unattempted'].map(x=>`${t(x)}: ${outcomes.filter(y=>y===x).length}`).join(' · ');
  $('review-list').replaceChildren(...session.entries.map((e,i)=>{
    const a=document.createElement('article');
    const outcome=outcomes[i];
    a.textContent=`${i+1}. ${t(outcome)} · ${e.attempts.length} ${t('attemptsLabel')}\n${e.publicItem.stem}\n`+
      (outcome==='unattempted'?t('solutionHidden'):`${t('solutionLabel')}: ${e.privateItem.solution}`);
    return a;
  }));
  const q=session.revisionQueue();
  $('revision-note').textContent=mode==='diagnostic'?t('diagRevisionNote'):t('revisionNote');
  const revisionBox=$('revision');revisionBox.replaceChildren();
  if(mode==='practice'&&q.length){
    for(const item of q){
      const entry=session.entries.find(e=>e.publicItem.itemId===item.itemId);
      const b=document.createElement('button');b.type='button';b.className='secondary';
      b.textContent=`${t(item.lastResult)} — ${entry.publicItem.stem}`;
      b.onclick=()=>enterRevision(item.itemId);
      revisionBox.append(b);
    }
  }else{
    const p=document.createElement('p');p.textContent=t('revisionEmpty');revisionBox.append(p);
  }
  $('revise').hidden=!(mode==='practice'&&q.length);
  $('continue-unattempted').hidden=!(mode==='practice'&&outcomes.includes('unattempted'));
  $('results-title').focus();
}
function enterRevision(itemId){
  const session=practice.session;
  const queue=session.revisionQueue().map(x=>x.itemId);
  if(!queue.length)return;
  const cursor=itemId?Math.max(0,queue.indexOf(itemId)):0;
  const index=session.entries.findIndex(e=>e.publicItem.itemId===queue[cursor]);
  session.setPosition({screen:'quiz',view:'revision',queue,cursor,index});
  lastFeedback=null;persist();render();
}
function goHome(focusResume=true){
  mode='home';show('home');refreshSaved();
  if(focusResume&&!$('resume').hidden)$('resume').focus();else $('start').focus();
}
function startPractice(selection,expectedSnapshot,replaceConfirmed){
  const session=createSession({edition:EDITION.code,fixtureVersion:FIXTURES.fixtureVersion,
    items:selectionItems(FIXTURES,selection),mode:'practice',selection});
  practice={session,expectedSnapshot};mode='practice';lastFeedback=null;
  persist({replaceConfirmed});
  render();
}
function requestStart(){
  const value=$('family').value;
  const selection=value==='mixed'?{kind:'mixed',familyId:null}:{kind:'family',familyId:value};
  const read=readStorage();
  if(!read.ok){setStatus(t('storageUnavailable'));return;}
  let unsaved=false;
  if(practice){try{unsaved=practice.session.serialize()!==practice.expectedSnapshot;}catch{unsaved=true;}}
  if(read.snapshot!==null||unsaved){
    pendingReplace={selection,snapshot:read.snapshot};
    $('replace-text').textContent=read.snapshot!==null?t('replaceSaved'):t('replaceUnsaved');
    $('replace-confirm').hidden=false;$('replace-cancel').focus();return;
  }
  startPractice(selection,null,false);
}
function resume(){
  const read=readStorage();
  if(!read.ok){setStatus(t('storageUnavailable'));refreshSaved();return;}
  if(read.snapshot===null){refreshSaved();setStatus(t('unreadableSaved'));return;}
  try{
    const {session,migrated}=restoreFromSnapshot(read.snapshot);
    practice={session,expectedSnapshot:read.snapshot};mode='practice';lastFeedback=null;
    if(migrated){
      // Explicit migration write: CAS against the exact v3 snapshot just read.
      if(persist({replaceConfirmed:true,announceSaved:false}))setStatus(t('migrated'));
    }else setStatus(t('resumed'));
    if(session.position.screen==='results')results();else render();
  }catch{
    setStatus(t('restoreFail'));refreshSaved();$('reset').focus();
  }
}
function onDraftInput(){
  const session=current();if(!session)return;
  const e=currentEntry(session);
  try{session.setDraft(e.publicItem.itemId,$('answer').value,$('working').value);}
  catch(err){$('draft-status').textContent=t('draftUnsaved');setStatus(t('saveFail')+' ('+(err.code||'draft')+')');return;}
  if(mode==='diagnostic'){$('draft-status').textContent=t('draftDiag');return;}
  const ok=persist({announceSaved:false});
  $('draft-status').textContent=session.drafts[e.publicItem.itemId]
    ?(ok?t('draftSaved'):t('draftUnsaved')):t('draftNone');
}
function init(){
  $('edition-line').textContent=EDITION.label;
  if(!isLocalQaEnabled(location)){$('disabled').hidden=false;return;}
  $('app').hidden=false;
  const langs=EDITION.code==='th'?[['th','ไทย'],['en','English']]:[['en','English']];
  for(const [v,label] of langs){const o=document.createElement('option');o.value=v;o.textContent=label;$('language').append(o);}
  $('language').value=lang;$('diagnostics').hidden=!FIXTURES.diagnostics.length;
  localize();refreshSaved({announceUnreadable:true});
  $('language').onchange=()=>{
    lang=$('language').value;localize();
    if(mode!=='home'&&current()){
      if(!$('results').hidden)results();else render('none');
    }
  };
  $('start').onclick=requestStart;
  $('replace-cancel').onclick=()=>{pendingReplace=null;$('replace-confirm').hidden=true;$('start').focus();};
  $('replace-confirm').onkeydown=ev=>{if(ev.key==='Escape')$('replace-cancel').onclick();};
  $('replace-yes').onclick=()=>{
    if(!pendingReplace)return;
    const read=readStorage();
    if(!read.ok){setStatus(t('storageUnavailable'));return;}
    if(read.snapshot!==pendingReplace.snapshot){
      pendingReplace.snapshot=read.snapshot;
      $('replace-text').textContent=t('replaceChanged');
      refreshSaved();$('replace-cancel').focus();return;
    }
    const {selection,snapshot}=pendingReplace;pendingReplace=null;$('replace-confirm').hidden=true;
    startPractice(selection,snapshot,true);
  };
  $('diagnostics').onclick=()=>{
    diag={session:createSession({edition:EDITION.code,fixtureVersion:FIXTURES.fixtureVersion,
      items:FIXTURES.diagnostics.slice(0,5),mode:'diagnostic',selection:{kind:'diagnostic',familyId:null}})};
    mode='diagnostic';lastFeedback=null;render();
  };
  $('resume').onclick=resume;
  $('reset').onclick=()=>{
    const read=readStorage();
    if(!read.ok){setStatus(t('storageUnavailable'));return;}
    pendingResetSnapshot=read.snapshot;
    $('reset-confirm').hidden=false;$('reset-cancel').focus();
  };
  $('reset-cancel').onclick=()=>{$('reset-confirm').hidden=true;$('reset').focus();};
  $('reset-confirm').onkeydown=ev=>{if(ev.key==='Escape')$('reset-cancel').onclick();};
  $('reset-yes').onclick=()=>{
    const r=resetSession(localStorage,key,{expectedSnapshot:pendingResetSnapshot});
    $('reset-confirm').hidden=true;
    if(r.ok){
      practice=null;hideRecovery();setStatus(t('resetDone'));refreshSaved();$('start').focus();
    }else{
      setStatus((r.code==='storage-conflict'?t('resetConflict'):t('resetFail'))+' ('+r.code+')');
      refreshSaved();
      if(!$('resume').hidden)$('resume').focus();else $('reset').focus();
    }
  };
  $('recovery-retry').onclick=()=>{if(persist({focusRecovery:true}))render('none');};
  $('recovery-load').onclick=()=>{
    const read=readStorage();
    if(!read.ok||read.snapshot===null){setStatus(t('deletedConflict'));refreshSaved();return;}
    try{
      const {session,migrated}=restoreFromSnapshot(read.snapshot);
      practice={session,expectedSnapshot:read.snapshot};mode='practice';lastFeedback=null;hideRecovery();
      if(migrated)persist({replaceConfirmed:true,announceSaved:false});
      setStatus(t('resumed'));
      if(session.position.screen==='results')results();else render();
    }catch{setStatus(t('restoreFail'));refreshSaved();}
  };
  $('recovery-replace').onclick=()=>{
    const read=readStorage();
    if(!read.ok){setStatus(t('storageUnavailable'));return;}
    // Explicit user choice: adopt the currently observed snapshot as the CAS
    // expectation, then replace it with the in-memory session.
    practice.expectedSnapshot=read.snapshot;
    if(persist({replaceConfirmed:true,focusRecovery:true}))render('none');
  };
  $('answer').oninput=onDraftInput;
  $('working').oninput=onDraftInput;
  $('check').onclick=()=>{
    const session=current(),e=currentEntry(session);
    const input=e.publicItem.format==='numeric'?$('answer').value:selectedOption;
    try{
      const r=session.attempt(e.publicItem.itemId,input,{working:$('working').value});
      lastFeedback={kind:'attempt',itemId:e.publicItem.itemId,result:r.result,hint:r.hint,solution:r.solution};
      if(mode==='practice')persist();
      render('none');$('feedback').focus();
    }catch(err){
      lastFeedback=null;const fb=$('feedback');fb.className='invalid';
      fb.textContent=t('invalid')+' ('+(err.code||'attempt')+')';fb.focus();
    }
  };
  $('hint').onclick=()=>{
    const e=currentEntry(current());
    lastFeedback={kind:'hint',itemId:e.publicItem.itemId,hint:e.privateItem.hint};
    render('none');
  };
  $('solution').onclick=()=>{
    const session=current(),e=currentEntry(session);
    lastFeedback={kind:'solution',itemId:e.publicItem.itemId,solution:session.reveal(e.publicItem.itemId).solution};
    render('none');
  };
  $('retry').onclick=()=>{
    const session=current(),e=currentEntry(session);
    session.setDraft(e.publicItem.itemId,'','');
    lastFeedback=null;
    if(mode==='practice')persist({announceSaved:false});
    render('answer');
  };
  $('next').onclick=()=>{
    const session=current(),p=session.position;lastFeedback=null;
    if(p.view==='revision'){
      if(p.cursor>=p.queue.length-1){results();return;}
      const cursor=p.cursor+1;
      const index=session.entries.findIndex(e=>e.publicItem.itemId===p.queue[cursor]);
      session.setPosition({screen:'quiz',view:'revision',queue:p.queue,cursor,index});
    }else{
      if(p.index>=session.entries.length-1){results();return;}
      session.setPosition({screen:'quiz',view:'all',queue:[],cursor:0,index:p.index+1});
    }
    if(mode==='practice')persist({announceSaved:false});
    render();
  };
  $('pause').onclick=()=>{
    if(mode==='diagnostic'){setStatus(t('diagLeft'));goHome();return;}
    if(persist({focusRecovery:true,announceSaved:false})){setStatus(t('paused'));goHome();}
  };
  $('review').onclick=()=>results();
  $('exit-revision').onclick=()=>{
    const session=practice.session,e=currentEntry(session);
    const index=session.entries.findIndex(x=>x.publicItem.itemId===e.publicItem.itemId);
    session.setPosition({screen:'quiz',view:'all',queue:[],cursor:0,index});
    lastFeedback=null;persist({announceSaved:false});render();
  };
  $('revise').onclick=()=>enterRevision(null);
  $('continue-unattempted').onclick=()=>{
    const session=practice.session;
    const index=session.entries.findIndex(e=>!e.attempts.length);
    if(index<0)return;
    session.setPosition({screen:'quiz',view:'all',queue:[],cursor:0,index});
    lastFeedback=null;persist({announceSaved:false});render();
  };
  $('back').onclick=()=>goHome();
}
init();
