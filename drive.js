// 사용자의 구글 드라이브와 브라우저가 직접 통신한다. 중간 서버는 없다.
// drive.file 권한만 쓰므로 이 앱이 만든 파일 말고는 볼 수 없다.
import * as Native from './native.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const NAME = '목표달성서포트_백업.json';
const API = 'https://www.googleapis.com';
let token = null, expires = 0;

export const hasToken = () => !!token && Date.now() < expires;
export const forget = () => { token = null; expires = 0; };

let gis;
export const loadGis = () => (gis ||= new Promise((ok, no) => {
  const s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client';
  s.onload = ok;
  s.onerror = () => { gis = null; s.remove(); no(new Error('구글 로그인을 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.')); };
  document.head.append(s);
}));

export async function signIn(clientId) {
  if (Native.isNative) { token = await Native.authorize(); expires = Date.now() + 50 * 6e4; return; }
  await loadGis();
  return new Promise((ok, no) => {
    google.accounts.oauth2.initTokenClient({
      client_id: clientId, scope: SCOPE,
      callback: (r) => {
        if (r.error) return no(new Error(`구글 로그인이 완료되지 않았습니다. (${r.error})`));
        if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return no(new Error('드라이브 권한에 체크해야 백업할 수 있습니다.'));
        token = r.access_token; expires = Date.now() + (Number(r.expires_in) - 60) * 1000; ok();
      },
      error_callback: (e) => no(new Error(e.type === 'popup_closed' ? '로그인 창이 닫혔습니다.' : '로그인 창을 열지 못했습니다. 팝업 차단을 확인해 주세요.')),
    }).requestAccessToken({ prompt: '' });
  });
}

async function call(path, opt = {}) {
  const r = await fetch(API + path, { ...opt, headers: { ...opt.headers, Authorization: `Bearer ${token}` } });
  if (r.status === 401) { forget(); throw new Error('구글 로그인이 만료됐습니다. 다시 동기화를 눌러 주세요.'); }
  if (!r.ok) throw new Error(`구글 드라이브 오류 (${r.status})`);
  return r;
}

// mergeFn은 드라이브 내용(없으면 null)을 받아 저장할 최종본을 돌려준다.
export async function sync(mergeFn) {
  const q = encodeURIComponent(`name='${NAME}' and trashed=false`);
  const { files } = await (await call(`/drive/v3/files?q=${q}&orderBy=createdTime&fields=files(id)`)).json();
  const id = files[0]?.id;
  const remote = id ? await (await call(`/drive/v3/files/${id}?alt=media`)).json() : null;
  const body = JSON.stringify(await mergeFn(remote));
  if (id) {
    await call(`/upload/drive/v3/files/${id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body });
  } else {
    const b = 'goal-support-boundary';
    const meta = JSON.stringify({ name: NAME, mimeType: 'application/json' });
    await call('/upload/drive/v3/files?uploadType=multipart', { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${b}` },
      body: `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${b}--` });
  }
}
