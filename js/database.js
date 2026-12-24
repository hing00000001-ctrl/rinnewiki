'use strict';
// 공개용 키만 사용합니다. 비밀 키와 데이터베이스 비밀번호는 브라우저에 넣지 않습니다.
const SUPABASE_URL = 'https://liixjevnrffwomlfarml.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_ngrn5pzDvKzykFaPVfWZFg_elWySkUd';
let wikiClient = null;
let databaseStatus = 'loading';
let databaseError = '';

function connectDatabase() {
    if (!wikiClient) {
        if (!window.supabase?.createClient) {
            throw new Error('Supabase 라이브러리를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.');
        }
        wikiClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
    }
    return wikiClient;
}

async function checkAdmin(userId) {
    if (!userId) return false;
    const { data, error } = await connectDatabase()
        .from('wiki_admins').select('user_id').eq('user_id', userId).maybeSingle();
    if (error) throw error;
    return data?.user_id === userId;
}

function documentFromRow(row) {
    const date = new Date(row.updated_at || row.created_at);
    return {
        id: row.id,
        deletedAt: row.deleted_at || null,
        revision: row.revision,
        commentSections: Array.isArray(row.comment_sections)?row.comment_sections:[],
        bodyImageUrls: Object.create(null),
        title: String(row.title ?? ''),
        category: String(row.category ?? ''),
        body: String(row.body ?? ''),
        profile: Array.isArray(row.profile) ? row.profile.filter(x => Array.isArray(x) && x.length === 2)
            .map(([key, value]) => [String(key ?? ''), String(value ?? '')]) : [],
        tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
        image: '',
        imagePath: typeof row.image_path === 'string' ? row.image_path : '',
        imageFiles: row.image_files && typeof row.image_files === 'object' && !Array.isArray(row.image_files) ? row.image_files : {},
        date: Number.isNaN(date.getTime()) ? '' : date.toLocaleString('sv-SE', { timeZone: 'Asia/Seoul', hour12: false }).slice(0, 16),
        isPublic: row.is_public === true
    };
}

async function readDocuments() {
    const { data, error } = await connectDatabase().from('documents')
        .select('id,title,category,body,profile,tags,image_path,image_files,created_at,updated_at,is_public,revision,deleted_at,comment_sections')
        .is('deleted_at',null)
        .order('updated_at', { ascending: false });
    if (error) throw error;
    return (data || []).map(documentFromRow).filter(doc => authState.admin || doc.isPublic);
}

// Storage: 관리자 세션의 JWT를 사용한 비공개 다운로드.
// 외부 공유 가능한 공개 URL이나 서명 URL을 만들지 않습니다.
const wikiBlobUrls = new Set();
const allowedWikiImageTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif']);
function isWikiBlobUrl(src) { return wikiBlobUrls.has(src); }
function clearWikiImages() {
    for (const url of wikiBlobUrls) URL.revokeObjectURL(url);
    wikiBlobUrls.clear();
    for (const key of Object.keys(bodyImages)) delete bodyImages[key];
}
function safeWikiStoragePath(path) {
    return typeof path === 'string' && path.length <= 500 &&
        /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\.[a-z0-9]+$/i.test(path) &&
        /\.(png|jpe?g|webp|gif|avif)$/i.test(path);
}
async function loadWikiImages(rows, revision) {
    if (revision !== authRevision) return 0;
    const jobs = [];
    for (const doc of rows) {
        if (!authState.admin && !doc.isPublic) continue;
        const names = collectImageReferences(doc.body,doc.profile);
        for (const name of names) {
            if (Object.hasOwn(doc.imageFiles,name) && safeWikiStoragePath(doc.imageFiles[name]))
                jobs.push({doc, name, path:doc.imageFiles[name]});
        }
        if (safeWikiStoragePath(doc.imagePath)) jobs.push({doc, path:doc.imagePath, profile:true});
    }
    // 동일 경로는 한 번만 다운로드하고, 메모리 안에서만 URL을 사용합니다.
    const urlsByPath = new Map();
    const paths = [...new Set(jobs.map(job => job.path))];
    // 동시 요청 수 제한. 로그아웃/다른 로그인 후의 응답은 폐기합니다.
    for (let i=0; i<paths.length; i+=3) {
        if (revision !== authRevision) return 0;
        await Promise.all(paths.slice(i,i+3).map(async path => {
            try {
                const {data,error} = await connectDatabase().storage.from('wiki-images')
                    .download(path, {}, {cache:'no-store'});
                if (revision !== authRevision || error || !data ||
                    !allowedWikiImageTypes.has(data.type) || data.size > 8*1024*1024) return;
                const url = URL.createObjectURL(data);
                wikiBlobUrls.add(url);
                urlsByPath.set(path,url);
            } catch { /* 이미지 오류가 본문 표시를 막지 않도록 함 */ }
        }));
    }
    if (revision !== authRevision) return 0;
    for (const job of jobs) {
        const url = urlsByPath.get(job.path);
        if (!url) continue;
        if (job.profile) job.doc.image=url;
        else job.doc.bodyImageUrls[job.name]=url;
    }
    return paths.length - urlsByPath.size;
}


// 서버 저장: 문서의 본문/프로필/이미지 매핑을 하나의 DB 변경으로 저장합니다.
const wikiFileExt = {'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif','image/avif':'avif'};
function draftDataImage(src) {
    return /^data:image\/(?:png|jpeg|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/.test(src||'');
}
function assertEditSession(revision) {
    if (!authState.admin || revision !== authRevision) throw new Error('관리자 세션이 변경되었습니다. 다시 로그인해 주세요.');
}
function dataImageBlob(src) {
    if (!draftDataImage(src)) throw new Error('이미지 형식이 올바르지 않습니다.');
    const [,mime,encoded] = src.match(/^data:([^;]+);base64,(.+)$/);
    const bytes = atob(encoded);
    if (!allowedWikiImageTypes.has(mime) || bytes.length > 8*1024*1024) throw new Error('이미지 형식 또는 8MB 용량 제한을 확인해 주세요.');
    return new Blob([Uint8Array.from(bytes,n=>n.charCodeAt(0))],{type:mime});
}
async function uploadWikiDraft(src, cache, sessionRevision) {
    assertEditSession(sessionRevision);
    if (cache.has(src)) return cache.get(src);
    const blob = dataImageBlob(src);
    const path = 'uploads/'+crypto.randomUUID()+'.'+wikiFileExt[blob.type];
    const {data,error} = await connectDatabase().storage.from('wiki-images').upload(path,blob,{
        contentType:blob.type, cacheControl:'0', upsert:false
    });
    if (error || !data) throw new Error('이미지 업로드 실패. 파일 형식, 크기 또는 관리자 권한을 확인해 주세요.');
    assertEditSession(sessionRevision);
    cache.set(src,path);
    return path;
}
function collectImageReferences(body, profile=[]) {
    const all = [body,...profile.map(row=>String(row[1]??''))].join('\n');
    return [...new Set([...all.matchAll(/\[\[파일:([^\]|]+)(?:\|[^\]]*)?\]\]/g)].map(m=>m[1]))];
}
async function saveWikiDocument(input, baseline, draftSources, profileDraft, cache, sessionRevision) {
    assertEditSession(sessionRevision);
    const names = collectImageReferences(input.body,input.profile);
    const previous = baseline?.imageFiles || {};
    const mapping = Object.create(null);
    // 새 파일을 전송하기 전에 모든 이미지 참조가 유효한지 검사합니다.
    for (const name of names) {
        if (!draftDataImage(draftSources[name]) && !(Object.hasOwn(previous,name) && safeWikiStoragePath(previous[name])))
            throw new Error('등록되지 않은 이미지: '+name+' — 이미지 삽입 버튼으로 추가해 주세요.');
    }
    if (profileDraft.touched && profileDraft.src && !draftDataImage(profileDraft.src))
        throw new Error('프로필 이미지 형식이 올바르지 않습니다.');
    // 기존 문서 수정에 한해 업로드 전에 충돌 가능성을 확인합니다.
    if (baseline) {
        const {data,error} = await connectDatabase().from('documents').select('revision').eq('id',baseline.id).maybeSingle();
        if (error || !data || data.revision !== baseline.revision)
            throw new Error('다른 관리자가 이 문서를 수정했거나 권한이 변경되었습니다. 내용을 복사해 둔 뒤 새로고침해 주세요.');
    }
    for (const name of names) {
        assertEditSession(sessionRevision);
        if (draftDataImage(draftSources[name])) mapping[name]=await uploadWikiDraft(draftSources[name],cache,sessionRevision);
        else mapping[name]=previous[name];
    }
    let imagePath = baseline?.imagePath || null;
    if (profileDraft.touched) imagePath = profileDraft.src ? await uploadWikiDraft(profileDraft.src,cache,sessionRevision) : null;
    assertEditSession(sessionRevision);
    const values = {title:input.title,category:input.category,body:input.body,profile:input.profile,tags:input.tags,
        is_public:input.isPublic,image_path:imagePath,image_files:mapping,comment_sections:savedCommentSections(input.body,baseline)};
    const table = connectDatabase().from('documents');
    // 조건부 UPDATE: 업로드 도중 다른 사람이 저장해도 기존 수정본을 덮어쓰지 않습니다.
    const result = baseline
        ? await table.update(values).eq('id',baseline.id).eq('revision',baseline.revision).is('deleted_at',null).select('id,title,revision').maybeSingle()
        : await table.insert(values).select('id,title,revision').maybeSingle();
    if (result.error?.code === '23505') throw new Error('같은 제목의 문서가 존재합니다. 휴지통도 확인해 주세요.');
    if (result.error) throw new Error('서버 저장을 확인하지 못했습니다. 내용을 보존하고 목록에서 저장 여부 및 권한을 확인해 주세요.');
    if (!result.data) throw new Error('다른 관리자가 먼저 수정했거나 권한이 변경되어 저장되지 않았습니다. 현재 내용을 복사한 뒤 새로고침해 주세요.');
    return result.data;
}

// 휴지통 및 변경 이력. 서버 RLS가 관리자 권한을 다시 검증합니다.
function requireWikiAdmin() {
    if (!authState.admin || databaseStatus !== 'ready') throw new Error('관리자 권한이 필요합니다.');
}
async function readWikiTrash() {
    requireWikiAdmin();
    const {data,error}=await connectDatabase().from('documents')
        .select('id,title,category,revision,deleted_at').not('deleted_at','is',null)
        .order('deleted_at',{ascending:false});
    if(error) throw new Error('휴지통을 불러오지 못했습니다.');
    return data||[];
}
async function readWikiHistory(documentId, offset=0) {
    requireWikiAdmin();
    const {data,error}=await connectDatabase().from('wiki_document_history')
        .select('document_id,revision,action,recorded_at,actor_id')
        .eq('document_id',documentId).order('revision',{ascending:false}).range(offset,offset+49);
    if(error) throw new Error('변경 이력을 불러오지 못했습니다.');
    return data||[];
}
async function readWikiVersion(documentId, revision) {
    requireWikiAdmin();
    const {data,error}=await connectDatabase().from('wiki_document_history')
        .select('document_id,revision,action,recorded_at,actor_id,snapshot')
        .eq('document_id',documentId).eq('revision',revision).maybeSingle();
    if(error||!data) throw new Error('이 버전을 불러오지 못했습니다.');
    return data;
}
async function changeWikiTrash(item, action, sessionRevision) {
    requireWikiAdmin();
    assertEditSession(sessionRevision);
    const table=connectDatabase().from('documents');
    let query;
    if(action==='trash') query=table.update({deleted_at:new Date().toISOString(),is_public:false})
        .eq('id',item.id).eq('revision',item.revision).is('deleted_at',null);
    else if(action==='restore') query=table.update({deleted_at:null,is_public:false})
        .eq('id',item.id).eq('revision',item.revision).not('deleted_at','is',null);
    else if(action==='purge') query=table.delete()
        .eq('id',item.id).eq('revision',item.revision).not('deleted_at','is',null);
    else throw new Error('지원하지 않는 작업입니다.');
    const {data,error}=await query.select('id,title').maybeSingle();
    if(error) throw new Error('서버에서 작업 결과를 확인하지 못했습니다. 다시 조회해 주세요.');
    if(!data) throw new Error('다른 관리자가 먼저 수정했거나 권한이 변경되었습니다. 새로고침해 주세요.');
    return data;
}
