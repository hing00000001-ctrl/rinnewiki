'use strict';
// 댓글의 문단 ID는 본문 순서와 독립적으로 유지합니다.
function commentHash(value){
 let h=14695981039346656037n;
 for(const c of String(value)){h=BigInt.asUintN(64,(h^BigInt(c.codePointAt(0)))*1099511628211n)}
 return h.toString(16).padStart(16,'0');
}
function commentSectionList(body,previous=[],saving=false){
 const sections=[];let current=null,n=0,sub=0;
 for(const line of String(body||'').split(/\r?\n/)){
  if(/^\[\^\d+\]:/.test(line))continue;
  const heading=line.match(/^(={2,3})\s*(.*?)\s*\1$/);
  if(heading){
   const depth=heading[1].length;
   if(depth===2){n++;sub=0}else{if(!n)n=1;sub++}
   current={title:heading[2],depth,dom:'sec-'+n+'-'+sub,lines:[]};sections.push(current);
  }else{
   if(!current){current={title:'도입부',depth:0,dom:'intro',lines:[]};sections.push(current)}
   current.lines.push(line);
  }
 }
 const candidates=Array.isArray(previous)?previous.filter(x=>x&&/^s-[a-f0-9]{16}$/.test(x.id)&&typeof x.title==='string'):[];
 const used=new Set();
 for(const s of sections){s.fingerprint=commentHash(s.lines.join('\n').trim());if(!s.depth)s.id='intro'}
 function match(s,predicate,allowIdentical=false){const available=candidates.filter(x=>!used.has(x.id)&&predicate(x));if(available.length===1||(allowIdentical&&available.length)){s.id=available[0].id;used.add(s.id)}}
 // 제목+내용, 제목, 내용 순서. 제목만 또는 내용만 바뀌어도 기존 ID를 최대한 보존합니다.
 for(const s of sections.filter(x=>x.depth))match(s,x=>x.depth===s.depth&&x.title===s.title&&x.fingerprint===s.fingerprint,true);
 for(const s of sections.filter(x=>x.depth&&!x.id))match(s,x=>x.depth===s.depth&&x.title===s.title);
 for(const s of sections.filter(x=>x.depth&&!x.id&&x.lines.join('').trim()))match(s,x=>x.depth===s.depth&&x.fingerprint===s.fingerprint);
 for(const s of sections.filter(x=>x.depth&&!x.id))match(s,x=>x.depth===s.depth&&x.title===s.title,true);
 const occurrences=new Map();
 for(const s of sections.filter(x=>x.depth)){
  const key=s.depth+':'+s.title;const count=(occurrences.get(key)||0)+1;occurrences.set(key,count);
  if(!s.id){
   let id='s-'+commentHash(key+':'+count),salt=0;
   if(saving)id='s-'+Array.from(crypto.getRandomValues(new Uint8Array(8)),x=>x.toString(16).padStart(2,'0')).join('');
   while(used.has(id)||candidates.some(x=>x.id===id))id='s-'+commentHash(key+':'+count+':'+(++salt));
   s.id=id;used.add(id);
  }
 }
 return sections.map(({lines,...s})=>s);
}
function savedCommentSections(body,baseline){
 const old=baseline?commentSectionList(baseline.body,baseline.commentSections):[];
 return commentSectionList(body,old,true).map(({id,title,depth,fingerprint})=>({id,title,depth,fingerprint}));
}
function commentLocal(key,value){
 try{if(value!==undefined)localStorage.setItem(key,value);return localStorage.getItem(key)}catch{return null}
}
function commentGuestToken(create=false){
 let token=commentLocal('rinnewiki-comment-guest-v1');
 if(!/^[a-f0-9]{64}$/.test(token||'')&&create){
  token=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
  if(commentLocal('rinnewiki-comment-guest-v1',token)!==token)throw new Error('브라우저 저장공간이 차단되어 댓글을 작성할 수 없습니다.');
 }
 return /^[a-f0-9]{64}$/.test(token||'')?token:null;
}
async function commentRpc(action,doc=null,section=null,payload={},createGuest=false){
 const {data,error}=await connectDatabase().rpc('wiki_comments',{p_action:action,p_document:doc,p_section:section,p_token:authState.user?null:commentGuestToken(createGuest),p_payload:payload});
 if(error)throw new Error(/[가-힣]/.test(error.message||'')?error.message:'댓글 서버 요청에 실패했습니다. 잠시 후 다시 시도해 주세요.');
 return data;
}
let commentView=null,quotePopup=null,quoteSelection=null,quoteTimer=null,commentVisible=true;
function commentSetVisible(view,visible){
 commentVisible=visible;
 view.root.toggleAttribute('data-comments-hidden',!visible);
 const toggle=view.root.querySelector('[data-comment-toggle]');
 if(toggle){toggle.setAttribute('aria-pressed',String(visible));toggle.textContent='댓글 표시: '+(visible?'켜짐':'꺼짐')}
 if(!visible){commentCloseQuote();clearTimeout(quoteTimer);for(const s of view.sections.values())if(s.panel.open)s.panel.close()}
}
function commentAlive(view){return view===commentView&&view?.session===authRevision&&view.root?.isConnected}
function commentCloseQuote(){quotePopup?.remove();quotePopup=null;quoteSelection=null}
function commentDate(value){
 const d=new Date(value);return Number.isNaN(d.valueOf())?'':d.toLocaleString('sv-SE',{timeZone:'Asia/Seoul',hour12:false}).slice(0,16);
}
function commentButton(section){
 const el=document.createElement('button');el.type='button';el.className='comment-bubble';el.dataset.commentOpen=section.id;
 el.setAttribute('aria-expanded','false');el.setAttribute('aria-haspopup','dialog');el.setAttribute('aria-label','댓글 열기');
 el.innerHTML='<span class="comment-icon" aria-hidden="true"></span><span data-comment-count>0</span>';return el;
}
function commentAttach(view,section,host,heading){
 const button=commentButton(section);heading.append(button);
 const panel=document.createElement('dialog');panel.className='comment-panel';panel.dataset.commentPanel=section.id;
 const titleId='comment-dialog-title-'+section.id;
 panel.setAttribute('aria-labelledby',titleId);
 panel.innerHTML='<div class="comment-dialog-header"><h3 id="'+esc(titleId)+'">'+esc(plainHeading(section.title||'문단'))+' · 댓글</h3><button type="button" class="comment-dialog-close" aria-label="댓글 창 닫기" data-comment-close autofocus>×</button></div><div class="comment-dialog-body"></div>';
 host.append(panel);
 const state={...section,button,panel,body:panel.querySelector('.comment-dialog-body'),open:false,quote:'',count:0,offset:0};
 panel.addEventListener('close',()=>{if(!panel.open){state.open=false;button.setAttribute('aria-expanded','false')}});
 view.sections.set(section.id,state);
}
function initWikiComments(doc){
 commentCloseQuote();clearTimeout(quoteTimer);commentView=null;
 $('main').removeAttribute('data-comments-hidden');
 if(!doc||!doc.id)return;
 const view={doc,session:authRevision,root:$('main'),sections:new Map(),nickname:null};
 commentView=view;
 commentSetVisible(view,commentVisible);
 for(const s of commentSectionList(doc.body,doc.commentSections)){
  if(!s.depth){
   const host=view.root.querySelector('.intro');if(!host||!host.textContent.trim())continue;
   const bar=document.createElement('div');bar.className='comment-intro-bar';host.before(bar);
   host.dataset.commentSection=s.id;commentAttach(view,s,host,bar);continue;
  }
  const host=document.getElementById(s.dom);if(!host)continue;
  const content=host.querySelector('.section-content');if(content)content.dataset.commentSection=s.id;
  commentAttach(view,s,host,host.querySelector('.section-title'));
 }
 void commentSummary(view);
}
async function commentSummary(view){
 try{
  const rows=await commentRpc('summary',view.doc.id);if(!commentAlive(view))return;
  for(const s of view.sections.values())s.count=0;
  for(const row of rows||[]){
   if(!view.sections.has(row.key)){
    if(!view.archive){view.archive=document.createElement('div');view.archive.className='comment-archive';view.archive.innerHTML='<h3>이전 문단의 댓글</h3><p class="muted">삭제되거나 변경되어 연결되지 않은 문단의 기록입니다.</p>';view.root.append(view.archive)}
    const host=document.createElement('div'),heading=document.createElement('div');heading.className='comment-archive-heading';heading.textContent=row.title||'이전 문단';host.append(heading);view.archive.append(host);
    commentAttach(view,{id:row.key,title:row.title||'이전 문단'},host,heading);view.sections.get(row.key).archived=true;
   }
   view.sections.get(row.key).count=Number(row.count)||0;
  }
  for(const s of view.sections.values()){s.button.querySelector('[data-comment-count]').textContent=s.count;s.button.setAttribute('aria-label','댓글 '+s.count+'개 열기');const count=s.panel.querySelector('[data-panel-count]');if(count)count.textContent=s.count;if(s.archived&&s.count===0){if(s.panel.open)s.panel.close();s.button.closest('.comment-archive-heading')?.parentElement?.remove();view.sections.delete(s.id)}}
  if(view.archive)view.archive.hidden=![...view.sections.values()].some(x=>x.archived);
 }catch(e){if(commentAlive(view))show(e.message)}
}
async function commentNickname(view){
 if(!authState.user)return '';
 if(view.nickname!==null)return view.nickname;
 const result=await commentRpc('profile');view.nickname=result.nickname||'';return view.nickname;
}
function commentPanelMarkup(s,nick){
 const identity=authState.user
  ?(nick?'<div class="comment-identity"><strong>'+esc(nick)+'</strong>'+(authState.admin?' <span class="comment-admin">관리자</span>':'')+'</div>':'<p class="comment-identity"><a href="#login">내 계정에서 닉네임을 먼저 설정하세요.</a></p>')
  :'<label class="comment-label">닉네임<input class="field" name="nickname" required minlength="2" maxlength="24" value="'+esc(commentLocal('rinnewiki-comment-last-name')||'')+'" placeholder="2~24자"></label>';
 return '<div class="comment-panel-head"><strong>댓글 <span data-panel-count>'+s.count+'</span></strong><button type="button" class="btn" data-comment-refresh>새로고침</button></div><div class="comment-list"></div><form class="comment-form">'+identity+
  '<div class="comment-quote-draft" hidden><blockquote></blockquote><button type="button" class="btn" data-comment-unquote>인용 제거</button></div>'+
  '<label class="comment-label">댓글<textarea class="field" rows="3" name="content" maxlength="1500" required placeholder="댓글을 입력하세요."></textarea></label><div class="comment-form-bottom"><small class="muted">'+(authState.user?'':'이 브라우저에 저장된 게스트 정보로 본인 댓글을 관리할 수 있습니다.')+'</small><button type="submit" class="btn primary" '+(authState.user&&!nick?'disabled':'')+'>댓글 작성</button></div><p class="comment-message" role="status"></p></form>';
}
function commentItemMarkup(c){
 return '<div class="comment-item" data-comment-id="'+esc(c.id)+'"><div class="comment-item-head"><strong>'+esc(c.nickname)+'</strong>'+(c.admin?' <span class="comment-admin">관리자</span>':'')+'<time>'+esc(commentDate(c.created_at))+(c.edited_at?' · 수정됨':'')+'</time></div>'+
  (c.quote?'<blockquote class="comment-quoted">'+esc(c.quote)+'</blockquote>':'')+
  '<div class="comment-content">'+esc(c.content)+'</div><div class="comment-actions">'+(c.can_edit?'<button type="button" data-comment-edit>수정</button>':'')+(c.can_delete?'<button type="button" data-comment-delete>삭제</button>':'')+'</div></div>';
}
async function commentLoad(view,s,offset=0){
 const version=(s.loadVersion||0)+1;s.loadVersion=version;
 const list=s.panel.querySelector('.comment-list');if(!list)return;
 const prev=list.innerHTML;
 list.innerHTML='<p class="muted">댓글 불러오는 중…</p>';
 try{
  const rows=await commentRpc('list',view.doc.id,s.id,{offset});
  if(!commentAlive(view)||s.loadVersion!==version)return;
  s.offset=offset;s.rows=rows||[];
  list.innerHTML=s.rows.length?s.rows.map(commentItemMarkup).join(''):'<p class="muted">아직 댓글이 없습니다.</p>';
  if(offset||s.rows.length===50)list.insertAdjacentHTML('beforeend','<div class="comment-page">'+(offset?'<button type="button" class="btn" data-comment-page="'+Math.max(0,offset-50)+'">최신 댓글</button>':'')+(s.rows.length===50?'<button type="button" class="btn" data-comment-page="'+(offset+50)+'">이전 댓글</button>':'')+'</div>');
  s.panel.querySelector('[data-panel-count]').textContent=s.count;
 }catch(e){if(commentAlive(view)&&s.loadVersion===version){list.innerHTML=prev||'<p class="muted">댓글을 불러오지 못했습니다.</p>';s.panel.querySelector('.comment-message').textContent=e.message}}
}
function commentApplyQuote(s,quote){
 s.quote=quote||'';const box=s.panel.querySelector('.comment-quote-draft');if(!box)return;
 box.hidden=!s.quote;box.querySelector('blockquote').textContent=s.quote;
}
async function commentOpen(view,s,quote=null){
 if(!commentAlive(view)||!s||!commentVisible)return;
 const wasOpen=s.panel.open;
 for(const other of view.sections.values())if(other!==s&&other.panel.open)other.panel.close();
 commentCloseQuote();
 if(!wasOpen)s.panel.showModal();
 s.open=true;s.button.setAttribute('aria-expanded','true');
 if(quote!==null)s.quote=quote;
 if(!s.panel.querySelector('.comment-form')){
  s.body.textContent='댓글 불러오는 중…';
  try{const nick=await commentNickname(view);if(!commentAlive(view)||!s.panel.open)return;if(!s.panel.querySelector('.comment-form'))s.body.innerHTML=commentPanelMarkup(s,nick);commentApplyQuote(s,s.quote);void commentLoad(view,s)}catch(e){if(commentAlive(view))s.body.textContent=e.message;return}
 }else if(!wasOpen)void commentLoad(view,s,s.offset);
 if(quote!==null){commentApplyQuote(s,quote);s.panel.querySelector('textarea')?.focus()}

}
function commentFindSection(target){
 const panel=target.closest?.('[data-comment-panel]');return panel&&commentView?.sections.get(panel.dataset.commentPanel);
}
async function commentPost(form){
 const view=commentView,s=commentFindSection(form);if(!commentAlive(view)||!s||s.busy)return;
 const message=form.querySelector('.comment-message'),button=form.querySelector('[type=submit]');
 const nickname=form.elements.nickname?.value.trim()||'',content=form.elements.content.value.trim();
 if(!content)return;
 s.busy=true;button.disabled=true;message.textContent='저장 중…';
 try{
  await commentRpc('post',view.doc.id,s.id,{nickname,content,quote:s.quote,title:s.title},true);
  if(!commentAlive(view))return;
  if(!authState.user)commentLocal('rinnewiki-comment-last-name',nickname);
  form.elements.content.value='';commentApplyQuote(s,'');message.textContent='댓글이 등록됐습니다.';void notificationRefresh();
  await commentSummary(view);if(commentAlive(view))await commentLoad(view,s);
 }catch(e){if(commentAlive(view))message.textContent=e.message}
 finally{s.busy=false;button.disabled=false}
}
async function commentMutate(view,s,item,action,content){
 if(!commentAlive(view)||s.busy)return;s.busy=true;
 const message=s.panel.querySelector('.comment-message');message.textContent='처리 중…';
 try{
  await commentRpc(action,view.doc.id,s.id,{id:item.dataset.commentId,content});
  if(!commentAlive(view))return;
  message.textContent=action==='delete'?'댓글이 삭제됐습니다.':'댓글이 수정됐습니다.';if(action==='edit')void notificationRefresh();
  await commentSummary(view);if(commentAlive(view)&&s.panel.isConnected)await commentLoad(view,s,s.offset);
 }catch(e){if(commentAlive(view))message.textContent=e.message}
 finally{s.busy=false}
}
function commentEditMarkup(item,row){
 if(item.querySelector('.comment-edit-form'))return;
 const box=document.createElement('form');box.className='comment-edit-form';
 box.innerHTML='<textarea class="field" name="content" rows="3" maxlength="1500" required></textarea><div class="comment-actions"><button class="btn" type="button" data-comment-cancel-edit>취소</button><button class="btn primary" type="submit">수정 저장</button></div>';
 box.elements.content.value=row.content;item.append(box);box.elements.content.focus();
}
function commentSelectionCheck(){
 commentCloseQuote();const view=commentView;if(!commentAlive(view)||!commentVisible)return;
 const selection=window.getSelection();if(!selection||selection.isCollapsed||!selection.rangeCount)return;
 const quote=selection.toString().trim();if(!quote||quote.length>500)return;
 const range=selection.getRangeAt(0);
 const element=node=>node.nodeType===1?node:node.parentElement;
 const a=element(range.startContainer),b=element(range.endContainer);
 if(a?.closest('.comment-panel,.note,.section-title')||b?.closest('.comment-panel,.note,.section-title'))return;
 const first=a?.closest('[data-comment-section]'),last=b?.closest('[data-comment-section]');
 if(!first||first!==last||!view.root.contains(first))return;
 const s=view.sections.get(first.dataset.commentSection);if(!s)return;
 const rect=range.getBoundingClientRect();if(!rect.width||rect.bottom<0||rect.top>innerHeight)return;
 quoteSelection={view,s,quote};quotePopup=document.createElement('button');quotePopup.className='comment-selection-popup';quotePopup.type='button';quotePopup.textContent='인용댓글 작성하기';
 quotePopup.addEventListener('pointerdown',e=>e.preventDefault());
 quotePopup.addEventListener('click',()=>{const q=quoteSelection;commentCloseQuote();window.getSelection()?.removeAllRanges();if(q)void commentOpen(q.view,q.s,q.quote)});
 document.body.append(quotePopup);
 const width=quotePopup.offsetWidth,height=quotePopup.offsetHeight;
 quotePopup.style.left=Math.max(8,Math.min(innerWidth-width-8,rect.left+rect.width/2-width/2))+'px';
 quotePopup.style.top=Math.max(8,Math.min(innerHeight-height-8,rect.top-height-8>=8?rect.top-height-8:rect.bottom+8))+'px';
}
function scheduleCommentSelection(){clearTimeout(quoteTimer);quoteTimer=setTimeout(commentSelectionCheck,120)}
document.addEventListener('selectionchange',scheduleCommentSelection);
document.addEventListener('pointerup',scheduleCommentSelection);
window.addEventListener('scroll',commentCloseQuote,{passive:true});window.addEventListener('resize',commentCloseQuote);
document.addEventListener('click',e=>{
 const view=commentView;if(!commentAlive(view))return;
 const btn=e.target.closest?.('button');if(!btn)return;
 if(btn.hasAttribute('data-comment-toggle')){commentSetVisible(view,!commentVisible);return}
 if(btn.hasAttribute('data-comment-open')){
  const s=view.sections.get(btn.dataset.commentOpen);if(!s)return;
  void commentOpen(view,s);return
 }
 const s=commentFindSection(btn);if(!s)return;
 if(btn.hasAttribute('data-comment-close')){s.panel.close();return}
 if(btn.hasAttribute('data-comment-refresh')){void commentSummary(view);void commentLoad(view,s,s.offset);return}
 if(btn.hasAttribute('data-comment-unquote')){commentApplyQuote(s,'');return}
 if(btn.hasAttribute('data-comment-page')){void commentLoad(view,s,Number(btn.dataset.commentPage));return}
 const item=btn.closest('[data-comment-id]');if(!item)return;
 const row=s.rows?.find(r=>r.id===item.dataset.commentId);
 if(btn.hasAttribute('data-comment-edit')&&row?.can_edit)commentEditMarkup(item,row);
 if(btn.hasAttribute('data-comment-cancel-edit'))item.querySelector('.comment-edit-form')?.remove();
 if(btn.hasAttribute('data-comment-delete')&&row?.can_delete&&window.confirm('댓글을 삭제할까요?'))void commentMutate(view,s,item,'delete');
});
document.addEventListener('submit',e=>{
 const form=e.target;
 if(form.matches?.('.comment-form')){e.preventDefault();void commentPost(form)}
 else if(form.matches?.('.comment-edit-form')){e.preventDefault();const s=commentFindSection(form);if(s)void commentMutate(commentView,s,form.closest('[data-comment-id]'),'edit',form.elements.content.value.trim())}
});
function commentAccountMarkup(){
 return '<form id="commentNicknameForm" class="comment-nickname-form"><label for="commentNickname">댓글 닉네임</label><input id="commentNickname" class="field" name="nickname" minlength="2" maxlength="24" required placeholder="2~24자" disabled><button type="submit" class="btn" disabled>닉네임 저장</button><p role="status" class="muted" id="commentNicknameStatus">닉네임 불러오는 중…</p></form>';
}
async function initCommentAccount(){
 const form=$('commentNicknameForm');if(!form)return;
 const session=authRevision;
 try{
  const data=await commentRpc('profile');if(!form.isConnected||session!==authRevision)return;
  form.elements.nickname.value=data.nickname||'';form.elements.nickname.disabled=false;form.querySelector('button').disabled=false;
  $('commentNicknameStatus').textContent=authState.admin?'관리자 배지가 댓글에 자동으로 표시됩니다.':'댓글에 표시되는 이름입니다.';
 }catch(e){if(form.isConnected)$('commentNicknameStatus').textContent=e.message}
}
document.addEventListener('submit',async e=>{
 const form=e.target;if(form.id!=='commentNicknameForm')return;e.preventDefault();
 const session=authRevision,button=form.querySelector('button'),out=$('commentNicknameStatus');button.disabled=true;
 try{const data=await commentRpc('nickname',null,null,{nickname:form.elements.nickname.value});if(form.isConnected&&session===authRevision){form.elements.nickname.value=data.nickname;out.textContent='닉네임을 저장했습니다.'}}
 catch(e){if(form.isConnected)out.textContent=e.message}
 finally{button.disabled=false}
});
