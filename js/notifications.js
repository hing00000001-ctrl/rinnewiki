'use strict';
// 활동 알림. 서버가 실제 저장을 완료한 이벤트만 표시합니다.
const notificationLabels={document_create:'새 문서',document_edit:'문서 수정',comment_add:'새 댓글',comment_edit:'댓글 수정'};
const notificationGuestKey='rinnewiki-notification-reads-v1';
let notificationSession=null,notificationGeneration=0,notificationRows=[],notificationSeen=new Set(),notificationBusy=false,notificationError='',notificationLoaded=false,notificationGuestSeen=new Set();
function notificationGuestRead(){
 try{const values=JSON.parse(localStorage.getItem(notificationGuestKey)||'[]');for(const id of Array.isArray(values)?values:[])if(/^\d+$/.test(String(id)))notificationGuestSeen.add(String(id))}catch{}
 return new Set(notificationGuestSeen);
}
function notificationGuestSave(ids){
 notificationGuestRead();for(const id of ids)notificationGuestSeen.add(String(id));
 try{localStorage.setItem(notificationGuestKey,JSON.stringify([...notificationGuestSeen].slice(-1000)))}catch{}
}
function notificationIsCurrent(g){return g===notificationGeneration&&authState.phase==='ready'&&notificationSession===authRevision}
function notificationPaint(){
 const dot=$('notificationDot'),button=$('notificationBell'),list=$('notificationList');
 const unread=notificationRows.filter(r=>!notificationSeen.has(String(r.id))).length;
 dot.hidden=unread===0;
 button.setAttribute('aria-label',unread?'알림 · 읽지 않은 활동 '+unread+'개':'알림');
 if(!notificationLoaded){list.innerHTML='<p class="notification-empty">'+(notificationError?'알림을 불러오지 못했습니다. 다시 시도해 주세요.':'알림 불러오는 중…')+'</p>';return}
 list.innerHTML=notificationRows.length?notificationRows.map(r=>{
  const title=r.documents?.title||'문서',label=notificationLabels[r.kind]||'문서 활동';
  const time=new Date(r.created_at).toLocaleString('sv-SE',{timeZone:'Asia/Seoul',hour12:false}).slice(0,16);
  return '<a class="notification-item" data-notification-id="'+esc(r.id)+'" href="'+esc(href(title))+'"><span class="notification-item-kind">'+esc(label)+(notificationSeen.has(String(r.id))?'':' <span class="notification-new">새 알림</span>')+'</span><strong>'+esc(title)+'</strong><time>'+esc(time)+'</time></a>';
 }).join(''):'<p class="notification-empty">아직 새 활동이 없습니다.</p>';
 $('notificationStatus').textContent=notificationError?'알림 상태를 갱신하지 못했습니다. 다시 시도해 주세요.':'최근 활동 최대 50개';
}
function notificationClose(){
 $('notificationPanel').hidden=true;$('notificationBell').setAttribute('aria-expanded','false');
}
async function notificationRefresh(){
 const g=notificationGeneration;
 if(!notificationIsCurrent(g)||notificationBusy||document.hidden)return;
 notificationBusy=true;notificationError='';
 try{
  const client=connectDatabase(),user=authState.user;
  const {data,error}=await client.from('wiki_notifications').select('id,kind,created_at,document_id,section_key,documents!inner(title)').order('id',{ascending:false}).limit(50);
  if(error)throw error;if(!notificationIsCurrent(g))return;
  const rows=data||[],ids=rows.map(r=>String(r.id));
  let seen;
  if(user&&ids.length){
   const result=await client.from('wiki_notification_reads').select('notification_id').eq('user_id',user.id).in('notification_id',ids);
   if(result.error)throw result.error;seen=new Set((result.data||[]).map(r=>String(r.notification_id)));
  }else seen=user?new Set():notificationGuestRead();
  if(!notificationIsCurrent(g))return;
  notificationRows=rows;notificationSeen=seen;notificationLoaded=true;notificationPaint();
  if(!$('notificationPanel').hidden&&!document.hidden){
   const unread=ids.filter(id=>!seen.has(id));
   if(unread.length){
    if(user){
     const result=await client.from('wiki_notification_reads').upsert(unread.map(id=>({user_id:user.id,notification_id:id})),{onConflict:'user_id,notification_id',ignoreDuplicates:true});
     if(result.error)throw result.error;
    }else notificationGuestSave(unread);
    if(!notificationIsCurrent(g))return;
    for(const id of unread)notificationSeen.add(id);
    notificationPaint();
   }
  }
 }catch(error){
  if(notificationIsCurrent(g)){notificationError='error';notificationPaint();$('notificationStatus').textContent='알림 상태를 갱신하지 못했습니다. 다시 시도해 주세요.'}
 }finally{if(notificationIsCurrent(g))notificationBusy=false}
}
function notificationSync(){
 const revision=authState.phase==='ready'?authRevision:null;
 if(revision===notificationSession)return;
 notificationSession=revision;notificationGeneration++;notificationBusy=false;notificationRows=[];notificationSeen=new Set();notificationLoaded=false;notificationError='';notificationClose();notificationPaint();
 $('notificationStatus').textContent='최근 활동 최대 50개';
 if(revision!==null)void notificationRefresh();
}
$('notificationBell').addEventListener('click',()=>{
 const panel=$('notificationPanel');
 if(!panel.hidden){notificationClose();return}
 panel.hidden=false;$('notificationBell').setAttribute('aria-expanded','true');notificationPaint();void notificationRefresh();
});
$('notificationRefresh').addEventListener('click',()=>void notificationRefresh());
document.addEventListener('click',e=>{
 const item=e.target.closest?.('[data-notification-id]');
 if(item){
  if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
  e.preventDefault();
  if(wikiSaveBusy)return;
  if($('editForm')&&!window.confirm('편집 중인 문서에서 이동할까요? 저장하지 않은 수정 내용은 사라질 수 있습니다.'))return;
  notificationClose();location.hash=item.getAttribute('href');void refreshWikiSession();return
 }
 if(!$('notificationPanel').hidden&&!e.target.closest?.('#notificationPanel,#notificationBell'))notificationClose();
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('notificationPanel').hidden){notificationClose();$('notificationBell').focus()}});
window.addEventListener('storage',e=>{if(e.key===notificationGuestKey&&!authState.user){notificationSeen=notificationGuestRead();notificationPaint();void notificationRefresh()}});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void notificationRefresh()});
window.addEventListener('focus',()=>void notificationRefresh());
setInterval(()=>void notificationRefresh(),30000);
