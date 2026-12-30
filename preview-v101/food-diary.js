import { drawClashes, mergeEdit, sameValue, showClash } from './edit-clash.js';
import {formDrafts} from './form-draft.js';
import {readDiaryText,FOOD_KEY,FOOD_LIMIT,FOOD_WARNING,EMPTY_DIARY,NUTRIENTS,validateDiary,saveEntry,deleteEntry,totalsForDate,emptyOnlyRestore,recentFoods,repeatEntryToDate} from './food-diary-core.js';
import { initSgFoodLookup } from './sg-food-lookup.js';
import { eachNewDay } from './new-day.js';
import { LABELLED_PROTEIN_PIECE } from './food-staples.js';
import {blankDailyFoodCsv,previewDailyFoodCsv,applyDailyFoodCsv} from './food-diary-csv.js';
import {laterDatesNote,readCsvBatch,previewFoodBatch} from './batch-import.js';
const $=id=>document.getElementById(id);
const number=value=>Number(value).toLocaleString('en-SG',{maximumFractionDigits:1});
const numeric=value=>value===''?null:Number(value);
const localDate=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
const span=(label,cls='')=>{const e=document.createElement('span');e.textContent=label;e.className=cls;return e;};
const button=(label,handler)=>{const e=document.createElement('button');e.type='button';e.className='btn secondary fd-small';e.textContent=label;e.addEventListener('click',handler);return e;};

const LOCKED='Not saved: the stored Food Diary changed and cannot be read. Nothing was overwritten. Keep website data intact.';

export function initFoodDiary(storage=localStorage){
  const status=$('fd-status'),form=$('fd-form'),date=$('fd-date');
  // known: the exact text this page last read or wrote. Anything else in storage came from another window.
  // editing: the saved values an opened food started from, box by box.
  let editing=null;
  let diary,known=null,locked=false,undo=null,pendingCsv=null,csvRead=0;
  try{const saved=storage.getItem(FOOD_KEY);known=saved;diary=saved?validateDiary(JSON.parse(saved)):EMPTY_DIARY();}
  catch(error){
    status.textContent='Saved Food Diary could not be read: '+error.message+'. Nothing was overwritten. Keep website data intact.';
    for(const id of ['fd-save','fd-import','fd-date','fd-export','fd-csv-file','fd-csv-template'])$(id).disabled=true;
    return;
  }
  // Daily links to the day it shows, as food-diary.html#2026-12-28. Anything else opens today.
  let day=localDate();
  const linked=globalThis.location?.hash.slice(1);
  date.value=day;
  if(/^\d{4}-\d{2}-\d{2}$/.test(linked)&&linked<day){try{totalsForDate(diary,linked);date.value=linked;}catch{/* Not a real date. */}}
  const inform=(message,error=false)=>{status.textContent=message;status.classList.toggle('fd-error',error);};
  function saveDownload(filename,contents,type){
    const blob=new Blob([contents],{type});
    const url=URL.createObjectURL(blob),link=document.createElement('a');
    link.href=url;link.download=filename;document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),3000);
  }
  function exportFoodBackup(){
    saveDownload('fitnesspilot-food-diary-v1.json',JSON.stringify(validateDiary(diary),null,2)+'\n','application/json');
  }
  function renderCsvPreview(){
    const host=$('fd-csv-preview');host.replaceChildren();host.hidden=!pendingCsv;
    if(!pendingCsv)return;
    const {preview,snapshot}=pendingCsv;
    const firstDate=preview.dates[0];
    const lastDate=preview.dates.at(-1);
    const dateSummary=preview.dates.length===1 ? firstDate :
      preview.dates.length+' dates ('+firstDate+' to '+lastDate+')';
    const count=document.createElement('p');
    count.textContent='CSV preview for '+dateSummary+': '+preview.add.length+
      ' new, '+preview.updates.length+' corrected, '+preview.skipped.length+
      ' unchanged. Nothing has been saved yet.';
    host.append(count);
    const later=laterDatesNote([...preview.add,...preview.updates.map(item=>item.after)],localDate());
    if(later){
      const note=document.createElement('p');note.className='notice warn';note.id='fd-csv-later';note.textContent=later;
      host.append(note);
    }
    const batch = preview.files && preview.files.length > 1;
    if(batch){
      const files=document.createElement('ul');
      for(const file of preview.files){
        const li=document.createElement('li');
        li.textContent=file.name+' · '+(file.duplicate?'Duplicate file, skipped':
          file.added+' new · '+file.corrected+' corrected · '+file.skipped+' unchanged');
        files.append(li);
      }
      host.append(files);
    }
    const list=document.createElement('ul');list.className='fd-csv-preview-list';
    for(const entry of [...preview.add,...preview.skipped]){
      const li=document.createElement('li');
      li.textContent=entry.date+' · '+entry.name+' · '+entry.occasion+' · '+entry.servings+' serving(s) · '+
        (entry.kcal===null?'unknown calories':number(entry.kcal*entry.servings)+' kcal')+
        (preview.skipped.includes(entry)?' (already imported)':'');
      list.append(li);
    }
    for(const {before,after} of preview.updates){
      const li=document.createElement('li');li.className='fd-csv-change';
      const title=document.createElement('strong');title.textContent=after.date+' · Correct: '+after.name;
      li.append(title);
      for(const key of ['servings',...NUTRIENTS]){
        if(before[key]===after[key])continue;
        const oldValue=before[key]===null?'unknown':number(before[key]);
        const newValue=after[key]===null?'unknown':number(after[key]);
        li.append(span(key+': '+oldValue+' → '+newValue+(key==='kcal'?' kcal/serving':
          NUTRIENTS.includes(key)?' g/serving':''),'fd-detail'));
      }
      list.append(li);
    }
    host.append(list);
    if(preview.add.length+preview.updates.length){
      const label=preview.updates.length ? 'Add '+preview.add.length+' · Correct '+preview.updates.length :
        'Import '+preview.add.length+' food entries';
      const ack=document.createElement('input');ack.type='checkbox';
      if(batch){
        host.append(button('Download pre-import Food Diary JSON backup',()=>{
          try{
            if(storage.getItem(FOOD_KEY)!==snapshot)throw Error('Food Diary changed. Reload and review the batch again.');
            exportFoodBackup();
          }catch(error){inform(error.message,true);}
        }));
        const check=document.createElement('label');
        check.append(ack,document.createTextNode(' I saved a backup of my current Food Diary.'));
        host.append(check);
      }
      const apply=button(label,()=>{
        try{
          if(batch&&!ack.checked)throw Error('Save and acknowledge a Food Diary backup before importing multiple files.');
          const start=later&&later+'\n\n';
          if(batch&&!preview.updates.length&&!confirm(start+'Import '+preview.add.length+' new food entries from the reviewed batch?'))return;
          if(!batch&&later&&!preview.updates.length&&!confirm(start+'Import '+preview.add.length+' food entries?'))return;
          if(preview.updates.length&&!confirm(start+'Add '+preview.add.length+' new and correct '+preview.updates.length+
              ' previously CSV-imported food(s) for '+dateSummary+'?'))return;
          // Recheck AFTER the modal: another tab may have changed localStorage.
          if(storage.getItem(FOOD_KEY)!==snapshot){
            pendingCsv=null;renderCsvPreview();
            throw Error('Food Diary changed since CSV preview. Choose the file again; nothing imported.');
          }
          const current=snapshot===null?EMPTY_DIARY():JSON.parse(snapshot);
          const out=applyDailyFoodCsv(current,preview,{apply:true,confirmed:true});
          persist(out.diary);undo=null;followEdit();render();
          inform('Added '+out.added+', corrected '+(out.updated||0)+
                 ', skipped '+out.skipped+' · '+dateSummary+'.');
        }catch(error){inform(error.message,true);}
      });
      apply.className='btn';host.append(apply);
    }else{
      const p=document.createElement('p');p.className='hint';
      p.textContent='All rows already match saved entries. Nothing to change.';
      host.append(p);
    }
    host.append(button('Cancel CSV preview',()=>{pendingCsv=null;renderCsvPreview();inform('CSV import canceled.');}));
  }

  // Reads foods another window saved, so this page never works from, or saves over, an older copy.
  // Missing data is not a newer version: the copy in memory may be the only one left.
  function syncStored(){
    let saved;
    try{saved=storage.getItem(FOOD_KEY);}catch{return false;}
    if(saved===null)locked=false;
    if(saved===null||saved===known)return false;
    known=saved;
    try{diary=validateDiary(JSON.parse(saved));locked=false;}
    catch{
      locked=true; // The readable copy stays on screen.
      inform(LOCKED,true);
      return true;
    }
    pendingCsv=null;renderCsvPreview();
    if(undo&&diary.entries.some(entry=>entry.id===undo.id))undo=null;
    const removed=$('fd-id').value&&!diary.entries.some(entry=>entry.id===$('fd-id').value);
    if(removed){$('fd-id').value='';$('fd-save').textContent='Save food';}
    if(removed)editing=null;
    followEdit();
    render();
    inform('Updated with changes from another window.'+(removed?' The food you were editing was deleted in another window. Saving adds it again.':''));
    return true;
  }
  function persist(next){
    const valid=validateDiary(next);
    if(syncStored()||locked){
      status.scrollIntoView({block:'center',behavior:'instant'});
      throw Error(locked?LOCKED:'Not saved yet: your Food Diary changed in another window. This page is now up to date. Check your entry, then try again.');
    }
    const text=JSON.stringify(valid);
    try{storage.setItem(FOOD_KEY,text);known=text;}
    catch(error){throw Error('Cannot save Food Diary ('+(error.name||'storage error')+'). Existing data was not replaced.');}
    diary=valid;pendingCsv=null;renderCsvPreview();
  }
  const BOXES={date:'Date',name:'Name',occasion:'Type',servings:'Servings',kcal:'Calories',protein:'Protein',carbs:'Carbs',fat:'Fat'};
  const boxes=read=>Object.fromEntries(Object.keys(BOXES).map(key=>[key,read(key)]));
  const typedFood=()=>boxes(key=>$('fd-'+key).value);
  const savedFood=()=>{const entry=diary.entries.find(e=>e.id===$('fd-id').value);return entry?boxes(key=>entry[key]===null?'':String(entry[key])):null;};
  // The opened food was saved elsewhere: untouched boxes follow it, and a box changed in both places becomes a question.
  function followEdit(){
    const saved=editing&&savedFood();
    if(!saved)return drawClashes(form,[]);
    const {values,clashes}=mergeEdit(editing,typedFood(),saved);
    for(const key of Object.keys(BOXES)){
      $('fd-'+key).value=values[key];
      if(sameValue(values[key],saved[key]))editing[key]=saved[key];
    }
    const settle=(key,value)=>{$('fd-'+key).value=value;editing[key]=saved[key];followEdit();if(!showClash(form))$('fd-save').focus({preventScroll:true});};
    drawClashes(form,clashes.map(key=>({label:BOXES[key],saved:saved[key],mine:values[key],
      keep:()=>settle(key,saved[key]),use:()=>settle(key,$('fd-'+key).value)})));
  }
  const TYPED=['name','occasion','servings',...NUTRIENTS];
  // Anything typed or changed that is not saved. A food only opened for editing does not count.
  function begun(){
    if(editing)return Object.keys(BOXES).some(key=>!sameValue($('fd-'+key).value,editing[key]));
    return Array.from(form.querySelectorAll('input:not([type=hidden]),select')).some(field=>(field.tagName==='SELECT'
      ?field.selectedIndex!==Math.max(0,Array.from(field.options).findIndex(option=>option.defaultSelected)):field.value!==field.defaultValue));
  }
  const mayReplace=()=>!begun()||confirm('Discard the food you are typing?');
  // Kept so that a reload, or leaving and coming back, does not lose typing.
  const draft=formDrafts('food',(()=>{try{return [sessionStorage,storage];}catch{return [storage];}})());
  const remember=()=>draft.keep(begun()?{date:date.value,id:$('fd-id').value,editing,fields:TYPED.map(key=>[key,$('fd-'+key).value])}:null);
  function restoreDraft(linkedDay){
    const kept=draft.read();
    if(!kept)return false;
    try{
      totalsForDate(diary,kept.date);
      if(!kept.fields.every(([key,value])=>TYPED.includes(key)&&typeof value==='string'))return false;
      const exists=kept.id&&kept.editing&&diary.entries.some(entry=>entry.id===kept.id);
      if(exists||!linkedDay)date.value=kept.date; // A new food follows the day that was opened; a saved one keeps its own.
      for(const [key,value] of kept.fields)$('fd-'+key).value=value;
      if(exists){$('fd-id').value=kept.id;editing=kept.editing;$('fd-save').textContent='Save changes';}
      return true;
    }catch{reset();return false;}
  }
  function reset(){
    editing=null;drawClashes(form,[]);
    form.reset();$('fd-id').value='';$('fd-save').textContent='Save food';
  }
  // Open past midnight: an untouched page moves on, but a food being typed or corrected keeps its day.
  function followDay(){
    const now=localDate(),was=day;
    if(now===was)return;
    day=now;
    if(date.value!==was)return;
    const typing=$('fd-id').value||Array.from(form.querySelectorAll('input:not([type=hidden]),select')).some(field=>(field.tagName==='SELECT'
      ?field.selectedIndex!==Math.max(0,Array.from(field.options).findIndex(option=>option.defaultSelected)):field.value!==field.defaultValue));
    if(typing)return inform('It is now '+now+'. This page stays on '+was+' because you had started a food.');
    date.value=now;undo=null;render();inform('It is a new day, so this page now shows '+now+'.');
  }
  function renderRecent(){
    const host=$('fd-recent');host.replaceChildren();
    const matches=recentFoods(diary,date.value,8);
    if(!matches.length){
      const p=document.createElement('p');p.className='hint';
      p.textContent='No earlier meals available yet. Save foods normally; they will appear here on following days.';
      host.append(p);return;
    }
    for(const food of matches){
      const article=document.createElement('article');article.className='fd-recent-entry';
      const summary=document.createElement('div');summary.className='fd-recent-desc';
      const title=document.createElement('strong');title.textContent=food.name;
      const sub=span(food.date+' · '+number(food.servings)+' serving(s) · '+(food.kcal===null?'unknown calories':number(food.kcal*food.servings)+' kcal'),'fd-detail');
      summary.append(title,sub);
      article.append(summary,button('Repeat on this day',()=>{
        try{
          persist(repeatEntryToDate(diary,food.id,date.value,crypto.randomUUID()));
          undo=null;render();inform('Copied the saved food and its previous portion. Edit if today’s serving differed.');
        }catch(error){inform(error.message,true);}
      }));
      host.append(article);
    }
  }
  function render(){
    renderRecent();
    const data=totalsForDate(diary,date.value);
    $('fd-count').textContent=data.count+' food/drink '+(data.count===1?'entry':'entries');
    for(const key of NUTRIENTS){
      const t=data.nutrients[key];
      $('fd-total-'+key).textContent=!data.count?'Not recorded':(t.unknown?'≥ ':'')+number(t.value)+' '+(key==='kcal'?'kcal':'g')+(t.unknown?' · '+t.unknown+' unknown':'');
    }
    const list=$('fd-list');list.replaceChildren();
    if(!data.count){const p=document.createElement('p');p.className='hint';p.textContent='No foods recorded for this day. This does not mean zero food was eaten.';list.append(p);}
    for(const entry of data.rows){
      const article=document.createElement('article');article.className='fd-entry';
      const head=document.createElement('div');head.className='fd-entry-main';
      const title=document.createElement('strong');title.textContent=entry.name;head.append(title);
      head.append(span(entry.occasion+' · '+number(entry.servings)+' serving(s)','fd-detail'));
      const values=document.createElement('div');values.className='fd-detail';
      values.textContent=NUTRIENTS.map(k=>(k==='kcal'?'Energy':k)+': '+(entry[k]===null?'unknown':number(entry[k]*entry.servings)+' '+(k==='kcal'?'kcal':'g'))).join(' · ');
      const actions=document.createElement('div');actions.className='fd-actions';
      actions.append(button('Edit',()=>{
        if(!mayReplace())return;
        $('fd-id').value=entry.id;date.value=entry.date;$('fd-name').value=entry.name;
        $('fd-occasion').value=entry.occasion;$('fd-servings').value=entry.servings;
        for(const k of NUTRIENTS)$('fd-'+k).value=entry[k]===null?'':entry[k];
        editing=savedFood();followEdit();
        $('fd-save').textContent='Save changes';form.scrollIntoView({behavior:'smooth',block:'start'});
      }));
      actions.append(button('Repeat today',()=>{
        try{persist(saveEntry(diary,{...entry,id:crypto.randomUUID(),date:date.value}));undo=null;render();inform('Repeated entry saved for selected date.');}
        catch(error){inform(error.message,true);}
      }));
      actions.append(button('Delete',()=>{
        if(!confirm('Delete “'+entry.name+'” from '+entry.date+'?'))return;
        try{persist(deleteEntry(diary,entry.id));undo=entry;if($('fd-id').value===entry.id)reset();render();inform('Deleted. Undo delete is available until your next change.');}
        catch(error){inform(error.message,true);}
      }));
      article.append(head,values,actions);list.append(article);
    }
    $('fd-undo').hidden=!undo;
    const room=FOOD_LIMIT-diary.entries.length;
    $('fd-room').hidden=room>FOOD_WARNING;
    $('fd-room').textContent=room>0?'Room for '+room+' more foods. Export a backup, then delete the oldest foods to make room.':'The Food Diary is full. Export a backup, then delete the oldest foods to make room.';
  }
  date.addEventListener('change',()=>{
    if(globalThis.location?.hash)history.replaceState(null,'',location.pathname+location.search); // A reload must not go back to the linked day.
    try{
      totalsForDate(diary,date.value);render();
      inform(editing?'You are still editing “'+editing.name+'”. Saving moves it to '+date.value+'. Tap Cancel edit if you only want to look at this day.':
        begun()?'Your unsaved food is still in the form. Saving records it on '+date.value+'.':'Showing selected day.');
    }
    catch(error){inform(error.message,true);}
  });
  form.addEventListener('submit',event=>{
    event.preventDefault();
    try{
      if(showClash(form))throw Error('Choose which values to keep first. Nothing was saved.');
      const entry={id:$('fd-id').value||crypto.randomUUID(),date:date.value,name:$('fd-name').value,
        occasion:$('fd-occasion').value,servings:Number($('fd-servings').value)};
      for(const k of NUTRIENTS)entry[k]=numeric($('fd-'+k).value);
      persist(saveEntry(diary,entry));undo=null;reset();render();inform('Food saved locally. Nutrient totals recalculated.');
    }catch(error){inform(error.message,true);}
  });
  $('fd-cancel').addEventListener('click',()=>{reset();inform('Edit canceled.');});
  $('fd-undo').addEventListener('click',()=>{
    if(!undo)return;
    try{persist(saveEntry(diary,undo));if(!editing&&!begun())date.value=undo.date;undo=null;render();inform('Deleted entry restored.');}
    catch(error){inform(error.message,true);}
  });
  $('fd-csv-template').addEventListener('click',()=>{
    try{
      const selected=date.value;
      saveDownload('FitnessPilot-daily-food-'+selected+'.csv',blankDailyFoodCsv(selected),'text/csv;charset=utf-8');
      inform('Blank daily CSV prepared for '+selected+'. Enter values per serving; leave unknown nutrients blank.');
    }catch(error){inform(error.message,true);}
  });
  $('fd-csv-file').addEventListener('change',async event=>{
    const files=Array.from(event.target.files||[]);event.target.value='';
    if(!files.length)return;
    const read=++csvRead;
    syncStored();
    pendingCsv=null;renderCsvPreview();
    try{
      const snapshot=storage.getItem(FOOD_KEY),input=await readCsvBatch(files,'food');
      if(read!==csvRead)return;
      if(storage.getItem(FOOD_KEY)!==snapshot)
        throw Error('Food Diary changed while reading the CSV. Choose it again.');
      const current=snapshot===null?EMPTY_DIARY():JSON.parse(snapshot);
      if(input.length>1&&JSON.stringify(validateDiary(current))!==JSON.stringify(diary))
        throw Error('Food Diary changed in another tab. Reload before importing multiple files.');
      const contents=input[0].text;
      const preview=input.length===1?previewDailyFoodCsv(current,contents):previewFoodBatch(current,input);
      pendingCsv={preview,snapshot};
      renderCsvPreview();
      inform('CSV preview ready. Review the dates and entries before importing.');
    }catch(error){if(read===csvRead)inform(error.message,true);}
  });
  $('fd-export').addEventListener('click',()=>{
    try{syncStored();exportFoodBackup();inform('Food Diary backup prepared. Save the file to Files.');}
    catch(error){inform(error.message,true);}
  });
  $('fd-import').addEventListener('change',async event=>{
    const file=event.target.files?.[0];event.target.value='';if(!file)return;
    syncStored();
    try{
      if(file.size>4000000)throw Error('Food Diary backup must be under 4 MB.');
      const imported=emptyOnlyRestore(diary,readDiaryText(await file.text()));
      if(!confirm('Restore '+imported.entries.length+' entries into the empty Food Diary? Existing workouts will not be changed.'))return;
      persist(imported);undo=null;render();inform('Diary restored from backup.');
    }catch(error){inform(error.message,true);}
  });
  function prefillStaple(servings){
    if(!mayReplace())return;
    reset();
    $('fd-name').value=LABELLED_PROTEIN_PIECE.name;
    $('fd-occasion').value=LABELLED_PROTEIN_PIECE.occasion;
    $('fd-servings').value=servings;
    for(const key of NUTRIENTS)$('fd-'+key).value=LABELLED_PROTEIN_PIECE[key];
    form.scrollIntoView({behavior:'smooth',block:'start'});
    inform((servings===3?'Three':'Six')+' pieces prefilled. Review and tap Save food to record this day. Nothing was saved yet.');
  }
  $('fd-staple-six').addEventListener('click',()=>prefillStaple(6));
  $('fd-staple-three').addEventListener('click',()=>prefillStaple(3));
  reset();
  const back=restoreDraft(date.value!==day);
  render();followEdit();renderCsvPreview();
  initSgFoodLookup({start:()=>{if(!mayReplace())return false;reset();return true;}});
  inform(back?'Not saved yet: the food you were typing is back. Check it and its day, then save, or tap Cancel edit to clear it.':'Food Diary is saved only in this browser. Export a backup regularly.');
  for(const type of ['input','change','click','submit'])document.addEventListener(type,remember);
  // Another window saved, or this one was frozen or in the background while it did.
  window.addEventListener('storage',syncStored);
  window.addEventListener('pageshow',event=>{if(event.persisted){syncStored();followDay();}});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){syncStored();followDay();}});
  eachNewDay(followDay);
}
if(typeof document!=='undefined'&&document.getElementById('fd-form'))initFoodDiary();
