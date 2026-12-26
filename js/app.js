'use strict';
// 문서 화면, 검색, 탐색, 테마 및 이벤트
function article(d){notes=[];let sections=parse(d.body);let toc='<nav class="toc" aria-label="목차"><strong>목차</strong><ol>'+sections.filter(s=>s.depth).map(s=>'<li class="'+(s.depth===3?'sub':'')+'"><a href="#'+s.id+'" data-anchor="'+s.id+'">'+s.num+' '+esc(plainHeading(s.title))+'</a></li>').join('')+'</ol></nav>';let profile=profileMarkup(d);return head(d.title, d.category,'<button type="button" class="btn" data-comment-toggle aria-pressed="true">댓글 표시: 켜짐</button>'+(authState.admin?'<a class="btn" href="#edit/'+enc(d.title)+'">편집</a><a class="btn" href="#history/'+enc(d.title)+'">역사</a><button type="button" class="btn" data-trash-document="'+esc(d.id)+'">삭제</button>':''))+'<div class="updated">최근 수정: '+esc(d.date)+(authState.admin?' · '+(d.isPublic?'공개':'비공개'):'')+'</div><div class="category"><span class="label">분류</span>'+categoriesOf(d).map(catlink).join(' <span class="muted">|</span> ')+'</div><div class="article-top">'+toc+profile+'</div>'+sectionMarkup(sections,authState.admin?d.title:false)+foot()}
function list(items){return items.length?items.map(d=>'<div class="list-row"><div>'+link(d.title)+'<div><small>'+esc(d.category)+'</small></div></div><small>'+esc(d.date)+'</small></div>').join(''):'<p class="empty">문서가 없습니다.</p>'}
function categoriesOf(d){return [...new Set([d.category,...(d.tags||[])].filter(Boolean))]}
function allCategories(){return [...new Set(docs.flatMap(categoriesOf))]}
function side(){ $('recentSide').innerHTML=docs.slice().sort((a,b)=>b.date.localeCompare(a.date)).slice(0,6).map(d=>'<li>'+link(d.title)+'<time>'+esc(d.date.slice(-5))+'</time></li>').join('');$('categorySide').innerHTML=allCategories().map(c=>'<li>'+catlink(c)+'<span class="muted">'+docs.filter(d=>categoriesOf(d).includes(c)).length+'</span></li>').join('')}
function show(msg){$('toast').textContent=msg;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,2600)}

function render(){let raw=location.hash.slice(1)||'home';let [page,...parts]=raw.split('/');let arg;try{arg=decodeURIComponent(parts.join('/'))}catch{arg=''}if(page==='random'){location.replace(docs.length?href(docs[Math.floor(Math.random()*docs.length)].title):'#home');return}let html='',d=find(arg);resetWikiHistoryView();resetEditDraft(); if(d?.bodyImageUrls)Object.assign(bodyImages,d.bodyImageUrls);activeEditor=null;bodyImageDraft=null;bodyImageReadId++;editingMode='visual';activeVisualRow=null;visualRange=null;
switch(page){
case 'home':html=head('린네위키:대문','대문')+'<p>린네위키에 오신 것을 환영합니다. 창작 세계관, 인물과 이야기를 문서로 정리하는 개인 위키입니다.</p><h2 class="section-title">문서 둘러보기</h2><div class="home-grid">'+docs.map(d=>'<a class="home-card" href="'+href(d.title)+'">'+esc(d.title)+'<span>'+esc(d.category)+'</span></a>').join('')+'</div><h2 class="section-title">문서 작성</h2><p>'+(authState.admin?'<a href="#new">새 문서 만들기</a> · ':'')+'<a href="#guide">문서 작성 도움말</a></p>';break;
case 'article':html=d?article(d):head(arg||'문서','문서')+'<p class="empty">문서를 찾을 수 없거나 열람 권한이 없습니다.</p>';break;
case 'recent':html=head('최근 변경','기록')+list(docs.slice().sort((a,b)=>b.date.localeCompare(a.date)));break;
case 'categories':html=head('분류','탐색')+allCategories().map(c=>'<div class="list-row">'+catlink(c)+'<small>'+docs.filter(d=>categoriesOf(d).includes(c)).length+'개 문서</small></div>').join('');break;
case 'category':html=head('분류: '+arg,'분류')+list(docs.filter(d=>categoriesOf(d).includes(arg)));break;
case 'search':{let q=arg.trim().toLowerCase();let matches=q?docs.filter(d=>(d.title+' '+categoriesOf(d).join(' ')+' '+d.body).toLowerCase().includes(q)):[];html=head('검색','탐색')+'<p class="muted">'+esc(arg)+' 검색 결과 '+matches.length+'건</p>'+list(matches);break}
case 'edit':html=authState.admin?(d?editor(d):head('문서를 찾을 수 없습니다.')):head('편집 권한 없음')+'<p class="banner">관리자만 편집할 수 있습니다.</p><a href="#login">로그인</a>';break;
case 'new':html=authState.admin?editor(null):head('편집 권한 없음')+'<p class="banner">관리자만 작성할 수 있습니다.</p><a href="#login">로그인</a>';break;
case 'history':html=authState.admin&&d?wikiHistoryMarkup(d):head('변경 이력','기록')+'<p class="banner">관리자만 변경 이력을 열람할 수 있습니다.</p>';break;
case 'trash':html=authState.admin?wikiTrashMarkup():head('휴지통','관리')+'<p class="banner">관리자만 접근할 수 있습니다.</p>';break;
case 'login':html=accountMarkup();break;
case 'guide':html=head('문서 작성 도움말','안내')+'<p>관리자는 문서와 이미지를 편집하고 서버에 저장할 수 있습니다.</p><h2 class="section-title">지원하는 예시 문법</h2><p><code>== 제목 ==</code> — 문단</p><p><code>[[문서명]]</code> — 내부 링크</p><p><code>[* 각주 내용]</code> — 각주</p><p><code>[^1]</code> + <code>[^1]: 각주 내용</code> — 번호 고정 각주 (본문 끝에 정의)</p><p><code>\'\'\'굵게\'\'\'</code> — 강조</p><p><code>* 항목</code> — 목록</p><p class="banner">문서와 이미지는 저장 버튼을 누르면 서버에 저장됩니다. 관리자는 역사 메뉴에서 이전 버전을 열람하고 휴지통에서 삭제 문서를 복구할 수 있습니다.</p>';break;
default:html=head('페이지를 찾을 수 없습니다.')+'<a href="#home">대문으로 돌아가기</a>';
}
if(page!=='login' && databaseStatus==='loading') html=head('린네위키')+'<p class="muted">서버 연결 중…</p>';
if(page!=='login' && databaseStatus==='error') html=head('연결 오류')+'<p class="banner">'+esc(databaseError)+'</p><button id="retryConnection" type="button" class="btn">다시 연결</button>';
const accountLink=$('accountLink');
if(accountLink){let label=authState.user?'내 계정':'로그인';accountLink.title=label;accountLink.setAttribute('aria-label',label);}
$('main').innerHTML=html;
initWikiComments(page==='article'&&databaseStatus==='ready'?d:null);
notificationSync();
if(page==='login'&&authState.user)void initCommentAccount();
const newLink=document.querySelector('[data-rail="new"]');if(newLink)newLink.hidden=!authState.admin||databaseStatus!=='ready';
if(newLink&&!$('trashRail')){const link=document.createElement('a');link.id='trashRail';link.href='#trash';link.className='secondary';link.dataset.rail='trash';link.textContent='▣　휴지통';newLink.after(link);}
if($('trashRail'))$('trashRail').hidden=!authState.admin||databaseStatus!=='ready';
if(databaseStatus==='ready'&&authState.admin&&page==='trash')void loadTrashView();
if(databaseStatus==='ready'&&authState.admin&&page==='history'&&d)void loadHistoryView(d,0);
if(databaseStatus==='ready'&&authState.admin&&(page==='new'||(page==='edit'&&d))&&$('visualPaper')){
    initVisualEditor();if(page==='new'&&arg)$('editTitle').value=arg;
}
document.title=(page==='article'&&arg?arg+' - ':'')+'린네위키';$('railDocuments').innerHTML=docs.map(d=>'<a href="'+href(d.title)+'" data-rail="article/'+esc(d.title)+'"'+(d.title.includes('/')?' data-subdoc="true"':'')+'>'+esc(d.title.includes('/')?d.title.split('/').at(-1):d.title)+'</a>').join('');document.querySelectorAll('[data-rail]').forEach(a=>a.classList.toggle('active',a.dataset.rail===(page==='article'?'article/'+arg:page)));side();window.scrollTo(0,0)}
document.addEventListener('click',e=>{let anchor=e.target.closest('[data-anchor]');if(anchor){e.preventDefault();document.getElementById(anchor.dataset.anchor)?.scrollIntoView({behavior:'smooth',block:'start'});return}let tog=e.target.closest('[data-toggle]');if(tog){let c=$(tog.dataset.toggle+'-content');c.hidden=!c.hidden;tog.textContent=c.hidden?'▸':'▾';tog.setAttribute('aria-expanded',String(!c.hidden));tog.setAttribute('aria-label',c.hidden?'문단 펼치기':'문단 접기');return}let ins=e.target.closest('[data-insert]');if(ins){let box=$('editBody');box.setRangeText(ins.dataset.insert,box.selectionStart,box.selectionEnd,'end');box.focus();return}if(e.target.id==='addProfileRow'){$('profileRows').insertAdjacentHTML('beforeend',rowMarkup());$('profileRows').lastElementChild.querySelector('input').focus();return}let action=e.target.closest('[data-row-action]');if(action){let row=action.closest('.profile-row'),type=action.dataset.rowAction;if(type==='remove')row.remove();if(type==='up'&&row.previousElementSibling)row.parentElement.insertBefore(row,row.previousElementSibling);if(type==='down'&&row.nextElementSibling)row.parentElement.insertBefore(row.nextElementSibling,row);return}if(e.target.id==='removeProfileImage'){profileImageTouched=true;imageReadToken++;imageLoading=false;draftImage='';$('profileImageInput').value='';$('profileImagePreview').innerHTML=imagePreview();return}if(e.target.id==='previewBtn'){if(imageLoading){show('이미지를 읽는 중입니다.');return}syncVisualBody();let sections=parse($('editBody').value);let profile=profileMarkup({title:$('editTitle').value.trim()||'새 문서',profile:collectProfile(),image:draftImage});$('preview').innerHTML='<h3>미리보기</h3>'+(profile?'<div class="article-top"><div></div>'+profile+'</div>':'')+sectionMarkup(sections)+foot();$('preview').hidden=false;$('preview').scrollIntoView({behavior:'smooth',block:'start'})}if(!e.target.closest('.search'))$('suggestions').hidden=true});
document.addEventListener('change',e=>{if(e.target.id!=='profileImageInput')return;const f=e.target.files?.[0];if(!f)return;const token=++imageReadToken;imageLoading=false;if(!['image/png','image/jpeg','image/webp','image/gif','image/avif'].includes(f.type)||f.size>8*1024*1024){show('지원되는 이미지 형식과 8MB 이하 파일을 선택하세요.');e.target.value='';return}imageLoading=true;let reader=new FileReader();reader.onload=()=>{if(token!==imageReadToken||!$('profileImagePreview'))return;imageLoading=false;if(!validImage(reader.result)){show('이미지 파일을 확인해 주세요.');return}draftImage=reader.result;profileImageTouched=true;$('profileImagePreview').innerHTML=imagePreview()};reader.onerror=()=>{if(token===imageReadToken){imageLoading=false;show('이미지를 읽을 수 없습니다.')}};reader.readAsDataURL(f)});
document.addEventListener('submit',e=>{if(e.target.id==='searchForm'){e.preventDefault();let q=$('searchInput').value.trim();if(q){location.hash='#search/'+enc(q);$('suggestions').hidden=true}}});
$('searchInput').addEventListener('input',()=>{let q=$('searchInput').value.trim().toLowerCase(),matches=q?docs.filter(d=>d.title.toLowerCase().includes(q)).slice(0,5):[];$('suggestions').innerHTML=matches.map(d=>link(d.title)).join('');$('suggestions').hidden=matches.length===0});$('suggestions').addEventListener('click',()=>$('suggestions').hidden=true);
$('themeBtn').addEventListener('click',()=>{let dark=document.documentElement.dataset.theme==='dark';document.documentElement.dataset.theme=dark?'light':'dark';$('themeLabel').textContent=dark?'다크':'라이트'});
let lastWikiHash=location.hash;
window.addEventListener('hashchange',()=>{
    if(wikiSaveBusy && $('editForm')) {history.replaceState(null,'',lastWikiHash||'#home');return;}
    lastWikiHash=location.hash;render();
});


// 휴지통·이력 관리자 화면. 계정/화면이 바뀌면 늦게 도착한 응답을 폐기합니다.
let historyViewRevision=0, trashRows=[], historyDocument=null, historyOffset=0, trashBusy=false;
function resetWikiHistoryView(){historyViewRevision++;trashRows=[];historyDocument=null;historyOffset=0;}
function wikiDate(value){const date=new Date(value);return value&&!Number.isNaN(date.getTime())?date.toLocaleString('sv-SE',{timeZone:'Asia/Seoul',hour12:false}).slice(0,19):'—';}
const actionLabels={baseline:'최초 이력 기록',create:'생성',edit:'수정',trash:'휴지통 이동',restore:'복구'};
function wikiActor(id){return !id?'이전/시스템':id===authState.user?.id?'나':('관리자 '+String(id).slice(0,8));}
function wikiTrashMarkup(){
    return head('휴지통','관리')+'<p class="muted">삭제한 문서를 복구하거나 영구 삭제할 수 있습니다. 복구한 문서는 비공개로 전환됩니다.</p><div id="trashRows" aria-live="polite">불러오는 중…</div><p id="trashStatus" role="status"></p>';
}
function wikiHistoryMarkup(d){
    return head(d.title+' · 문서 역사','기록','<a class="btn" href="'+href(d.title)+'">문서로</a>')+'<p class="muted">변경 이력은 시스템을 설치한 시점부터 기록됩니다.</p><div id="historyList" aria-live="polite">불러오는 중…</div><div id="historyVersion" aria-live="polite"></div>';
}
function stillViewing(token,session,target){return token===historyViewRevision&&session===authRevision&&authState.admin&&Boolean($(target));}
async function loadTrashView(){
    const token=++historyViewRevision,session=authRevision;
    try{
        const rows=await readWikiTrash();
        if(!stillViewing(token,session,'trashRows'))return;
        trashRows=rows;
        $('trashRows').innerHTML=rows.length?rows.map((d,i)=>'<div class="list-row"><div><strong>'+esc(d.title)+'</strong><div><small>'+esc(wikiDate(d.deleted_at))+' 삭제</small></div></div><div class="actions"><button class="btn" data-trash-action="restore" data-trash-index="'+i+'">복구</button><button class="btn" data-trash-action="purge" data-trash-index="'+i+'">영구 삭제</button></div></div>').join(''):'<p class="empty">휴지통이 비어 있습니다.</p>';
    }catch(error){if(stillViewing(token,session,'trashRows'))$('trashRows').textContent=error.message;}
}
async function loadHistoryView(d,offset){
    const token=++historyViewRevision,session=authRevision;
    historyDocument=d;historyOffset=offset;
    try{
        const rows=await readWikiHistory(d.id,offset);
        if(!stillViewing(token,session,'historyList'))return;
        $('historyList').innerHTML=(rows.length?rows.map(row=>'<div class="list-row"><div><strong>r'+esc(row.revision)+' · '+esc(actionLabels[row.action]||row.action)+'</strong><div><small>'+esc(wikiDate(row.recorded_at))+' · '+esc(wikiActor(row.actor_id))+'</small></div></div><button type="button" class="btn" data-wiki-version="'+esc(row.revision)+'">보기</button></div>').join(''):'<p class="empty">이력이 없습니다.</p>')+'<div class="actions">'+(offset>0?'<button class="btn" id="historyPrev">이전</button>':'')+(rows.length===50?'<button class="btn" id="historyNext">다음</button>':'')+'</div>';
        $('historyVersion').innerHTML='';
    }catch(error){if(stillViewing(token,session,'historyList'))$('historyList').textContent=error.message;}
}
async function viewWikiHistoryVersion(revision){
    const doc=historyDocument;if(!doc)return;
    const token=++historyViewRevision,session=authRevision;
    $('historyVersion').textContent='이전 버전 불러오는 중…';
    try{
        const row=await readWikiVersion(doc.id,revision);
        if(!stillViewing(token,session,'historyVersion'))return;
        const s=row.snapshot||{};
        const profile=Array.isArray(s.profile)?s.profile.filter(x=>Array.isArray(x)&&x.length===2):[];
        $('historyVersion').innerHTML='<h2 class="section-title">r'+esc(row.revision)+' · '+esc(actionLabels[row.action]||row.action)+'</h2><p class="muted">'+esc(wikiDate(row.recorded_at))+' · '+esc(wikiActor(row.actor_id))+'</p><p>제목: '+esc(s.title)+' / 분류: '+esc(s.category)+' / '+(s.is_public?'공개':'비공개')+'</p>'+(profile.length?'<table class="profile">'+profile.map(([k,v])=>'<tr><th>'+esc(k)+'</th><td>'+esc(v)+'</td></tr>').join('')+'</table>':'')+'<label for="oldWikiBody">이전 본문 (위키 소스)</label><textarea id="oldWikiBody" class="field" readonly rows="18">'+esc(s.body)+'</textarea>';
    }catch(error){if(stillViewing(token,session,'historyVersion'))$('historyVersion').textContent=error.message;}
}
async function applyTrashAction(item,action,button){
    if(!authState.admin||trashBusy||wikiSaveBusy||!item)return;
    if(action==='trash'&&!window.confirm('「'+item.title+'」 문서를 휴지통으로 이동할까요? 문서와 연결된 이미지는 공개되지 않습니다.'))return;
    if(action==='restore'&&!window.confirm('「'+item.title+'」 문서를 비공개 상태로 복구할까요?'))return;
    if(action==='purge'&&window.prompt('문서와 그 변경 이력이 영구 삭제됩니다. 취소할 수 없습니다. 삭제하려면 문서 제목을 정확히 입력하세요.','')!==item.title)return;
    const session=authRevision;
    trashBusy=true;button.disabled=true;
    try{
        await changeWikiTrash(item,action,session);
        if(session!==authRevision)return;
        if(action==='trash')location.hash='#trash';
        else if(action==='restore')location.hash=href(item.title);
        await refreshWikiSession();
        if(authState.admin)show(action==='trash'?'휴지통으로 이동했습니다.':action==='restore'?'비공개 문서로 복구했습니다.':'문서와 변경 이력을 영구 삭제했습니다.');
    }catch(error){if(session===authRevision){show(error.message);if($('trashStatus'))$('trashStatus').textContent=error.message;}}
    finally{trashBusy=false;button.disabled=false;}
}
document.addEventListener('click',e=>{
    const button=e.target.closest?.('[data-trash-document],[data-trash-action],[data-wiki-version],#historyPrev,#historyNext');
    if(!button||!authState.admin)return;
    if(button.dataset.trashDocument){const item=docs.find(d=>d.id===button.dataset.trashDocument);void applyTrashAction(item,'trash',button);}
    else if(button.dataset.trashAction){const item=trashRows[Number(button.dataset.trashIndex)];void applyTrashAction(item,button.dataset.trashAction,button);}
    else if(button.dataset.wikiVersion!==undefined){void viewWikiHistoryVersion(button.dataset.wikiVersion);}
    else if(button.id==='historyPrev'&&historyDocument)void loadHistoryView(historyDocument,Math.max(0,historyOffset-50));
    else if(button.id==='historyNext'&&historyDocument)void loadHistoryView(historyDocument,historyOffset+50);
});
initWikiAuth();
