'use strict';
let authState = { phase: 'loading', user: null, admin: false, error: '' };
let authBusy = false;
let authRevision = 0;
let authSubscription = null;

function clearLoadedDocuments() {
    clearWikiImages();
    docs = [];
    notes = [];
    noteRefs = new Set();
    draftImage = '';
    activeEditor = null;
    if ($('suggestions')) {
        $('suggestions').hidden = true;
        $('suggestions').innerHTML = '';
    }
    const lightbox = $('wikiImageLightbox');
    if (lightbox?.open) lightbox.close();
    lightbox?.querySelector('img')?.removeAttribute('src');
}

async function refreshWikiSession() {
    const revision = ++authRevision;
    clearLoadedDocuments();
    authState = { phase: 'loading', user: null, admin: false, error: '' };
    databaseStatus = 'loading';
    databaseError = '';
    render();
    let missingImages = 0;
    try {
        const client = connectDatabase();
        const { data: sessionData, error: sessionError } = await client.auth.getSession();
        if (sessionError) throw sessionError;
        let user = null;
        let admin = false;
        let adminError = '';
        if (sessionData.session) {
            const { data, error } = await client.auth.getUser();
            if (error || !data.user) throw error || new Error('세션을 확인할 수 없습니다.');
            user = data.user;
            try {
                admin = await checkAdmin(user.id);
            } catch {
                adminError = '관리자 권한을 확인하지 못했습니다. 관리자 테이블과 RLS 정책을 확인해 주세요.';
            }
        }
        if (revision !== authRevision) return;
        authState = { phase: 'ready', user, admin, error: adminError };
        try {
            const rows = await readDocuments();
            if (revision !== authRevision) return;
            missingImages = await loadWikiImages(rows, revision);
            if (revision !== authRevision) return;
            docs = rows;
            databaseStatus = 'ready';
        } catch {
            if (revision !== authRevision) return;
            databaseStatus = 'error';
            databaseError = '문서를 불러오지 못했습니다. Supabase 연결과 documents 테이블의 RLS 정책을 확인해 주세요.';
        }
    } catch {
        if (revision !== authRevision) return;
        authState = { phase: 'error', user: null, admin: false, error: '세션을 확인하지 못했습니다. 인터넷 연결과 Supabase 설정을 확인한 뒤 다시 시도해 주세요.' };
        databaseStatus = 'error';
        databaseError = authState.error;
    }
    if (revision === authRevision) {
        render();
        if (missingImages) show("일부 이미지를 불러오지 못했습니다. Storage 파일과 권한을 확인해 주세요.");
    }
}

function initWikiAuth() {
    try {
        const client = connectDatabase();
        // 콜백 내부에서 SDK 비동기 호출을 기다리지 않습니다.
        const { data } = client.auth.onAuthStateChange((event, session) => {
            if (event === 'INITIAL_SESSION' || event === 'TOKEN_REFRESHED') return;
            if (authBusy) return; // 직접 로그인/로그아웃은 자체적으로 갱신
            if (event === 'SIGNED_IN' && authState.user?.id === session?.user?.id) return;
            // 다른 탭의 로그아웃/계정 변경 시 이전 문서를 지웁니다.
            ++authRevision;
            clearLoadedDocuments();
            authState = { phase: 'loading', user: null, admin: false, error: '' };
            databaseStatus = 'loading';
            render();
            setTimeout(() => void refreshWikiSession(), 0);
        });
        authSubscription = data.subscription;
    } catch {
        // refreshWikiSession에서 연결 실패 화면 표시
    }
    void refreshWikiSession();
}

function accountMarkup() {
    const heading = head('로그인', '계정');
    if (authState.phase === 'loading') return heading + '<p class="muted">로그인 상태 확인 중…</p>';
    if (authState.phase === 'error') return heading + '<p class="banner">' + esc(authState.error) + '</p><button class="btn" id="retryConnection">다시 연결</button>';
    if (authState.user) {
        const label = authState.admin ? '관리자 인증 완료' : '관리자 권한 없음';
        return head('내 계정', '계정') + '<div class="login-form"><p class="banner">' + esc(label) + '</p>'
            + '<p>이메일: ' + esc(authState.user.email || '') + '</p>' + commentAccountMarkup()
            + (authState.error ? '<p role="alert" class="muted">' + esc(authState.error) + '</p>' : '')
            + '<button class="btn primary" type="button" id="logoutBtn">로그아웃</button>'
            + '<p id="authMessage" role="status" aria-live="polite"></p><p><a href="#home">대문으로 돌아가기</a></p></div>';
    }
    return heading + '<form id="loginForm" class="login-form"><label for="account">이메일</label>'
        + '<input id="account" class="field" type="email" required autocomplete="username" placeholder="이메일">'
        + '<label for="password">비밀번호</label><input id="password" class="field" type="password" required autocomplete="current-password" placeholder="비밀번호">'
        + '<button class="btn primary" type="submit">로그인</button><p id="authMessage" role="status" aria-live="polite"></p>'
        + '<a href="#home">대문으로 돌아가기</a></form>';
}

function setAuthMessage(message) {
    const out = $('authMessage');
    if (out) out.textContent = message;
}

async function loginWiki(form) {
    if (authBusy || authState.phase !== 'ready' || authState.user) return;
    const email = $('account').value.trim();
    const password = $('password').value;
    if (!email || !password) return;
    const button = form.querySelector('button[type=submit]');
    authBusy = true;
    button.disabled = true;
    setAuthMessage('로그인 중…');
    try {
        const { error } = await connectDatabase().auth.signInWithPassword({ email, password });
        if ($('password')) $('password').value = '';
        if (error) {
            setAuthMessage('로그인하지 못했습니다. 이메일, 비밀번호, 인증 상태를 확인해 주세요.');
            return;
        }
        await refreshWikiSession();
    } catch {
        if ($('password')) $('password').value = '';
        setAuthMessage('로그인 요청에 실패했습니다. 인터넷 연결을 확인해 주세요.');
    } finally {
        button.disabled = false;
        authBusy = false;
    }
}

async function logoutWiki(button) {
    if (authBusy) return;
    authBusy = true;
    button.disabled = true;
    setAuthMessage('로그아웃 중…');
    try {
        const { error } = await connectDatabase().auth.signOut({ scope: 'local' });
        if (error) {
            setAuthMessage('로그아웃에 실패했습니다. 다시 시도해 주세요.');
            return;
        }
        await refreshWikiSession();
    } catch {
        setAuthMessage('로그아웃 요청에 실패했습니다.');
    } finally {
        authBusy = false;
        button.disabled = false;
    }
}

document.addEventListener('submit', event => {
    if (event.target.id !== 'loginForm') return;
    event.preventDefault();
    void loginWiki(event.target);
});
document.addEventListener('click', event => {
    if (event.target.id === 'logoutBtn') void logoutWiki(event.target);
    if (event.target.id === 'retryConnection' && !authBusy) {
        if (!authSubscription) initWikiAuth();
        else void refreshWikiSession();
    }
});
