import * as C from './core.js';
import * as DB from './store.js';
import * as Drive from './drive.js';
import * as Native from './native.js';

const VERSION = '1.1.0';
const LATEST_APK = 1; // android/app/build.gradle의 versionCode와 맞춘다.
const APK_URL = 'https://todayplus.github.io/goal-checker/download/goal-checker.apk';
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n) => (n == null ? '' : Number(n).toLocaleString('ko-KR', { maximumFractionDigits: 2 }));
const pct = (r) => (r == null ? '–' : `${Math.round(r * 100)}%`);
const md = (s) => { const d = C.toDate(s); return `${d.getMonth() + 1}월 ${d.getDate()}일`; };
const COLORS = [['#c2410c', '주황'], ['#b4235a', '자주'], ['#6d3fc0', '보라'], ['#1d5fc4', '파랑'], ['#0b7285', '청록'], ['#2b7a3d', '초록'], ['#8a5a00', '황토'], ['#475569', '회색']];
const EMOJI = ['🎯', '💧', '🚶', '🏃', '💪', '⚽', '🧘', '📚', '✍️', '🗣️', '💻', '💊', '🥗', '🍎', '🌙', '⏰', '💰', '🧹', '🎸', '🙏', '⚖️', '🚭', '🍺', '📵'];
const TYPE = {
  check: ['체크', '했는지만 표시해요'], amount: ['목표량', '8잔, 20쪽처럼 양을 채워요'], time: ['시간', '타이머로 분을 채워요'],
  limit: ['줄이기', '정한 양을 넘지 않아요'], stage: ['단계 목표', '큰 목표를 작은 단계로 나눠요'],
};
const ALL = [0, 1, 2, 3, 4, 5, 6];
const TEMPLATES = [
  { name: '물 마시기', emoji: '💧', type: 'amount', target: 8, unit: '잔', step: 1, color: '#1d5fc4' },
  { name: '걷기', emoji: '🚶', type: 'time', target: 30, unit: '분', step: 10, color: '#2b7a3d' },
  { name: '책 읽기', emoji: '📚', type: 'amount', target: 20, unit: '쪽', step: 5, color: '#8a5a00' },
  { name: '체중 줄이기', emoji: '⚖️', type: 'stage', unit: 'kg', color: '#c2410c' },
  { name: '돈 모으기', emoji: '💰', type: 'stage', unit: '만원', color: '#0b7285' },
  { name: '운동하기', emoji: '💪', type: 'check', freq: { kind: 'week', times: 3 }, color: '#b4235a' },
  { name: '영양제 먹기', emoji: '💊', type: 'check', reminders: ['08:00'], color: '#6d3fc0' },
  { name: '커피 줄이기', emoji: '☕', type: 'limit', target: 2, unit: '잔', step: 1, color: '#475569' },
];

let st = C.emptyState();
let local = { theme: 'auto', clientId: '', connected: false, lastSync: 0, dirty: false, timer: null, fired: {}, snooze: [] };
let tab = 'today', date = C.ymd(), today = C.ymd(), sheet = null, pendingReload = false, installEvt = null, syncing = false;

const goal = (id) => st.goals.find((g) => g.id === id && !g.deleted);
const saveLocal = () => DB.set('local', local);
async function save() {
  local.dirty = true;
  try { await DB.set('state', st); await saveLocal(); } catch { toast('저장하지 못했습니다. 휴대폰 저장 공간을 확인해 주세요.'); }
  Native.push(st);
  clearTimeout(save.t);
  if (local.connected && (Drive.hasToken() || Native.isNative)) save.t = setTimeout(() => sync(true), 4000);
}
function toast(msg, undo) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button>되돌리기</button>' : ''}`;
  if (undo) $('button', t).onclick = () => { undo(); t.className = ''; };
  t.className = 'on'; clearTimeout(toast.t); toast.t = setTimeout(() => { t.className = ''; }, undo ? 5000 : 3000);
}

/* ---------- 기록 ---------- */
function setLog(gid, d, patch, { undo = false } = {}) {
  const g = goal(gid); if (!g) return;
  const key = C.logKey(gid, d), old = st.logs[key];
  const before = C.dayScore(st, d);
  const stageBefore = g.type === 'stage' ? C.stageInfo(st, g).passed : 0;
  st.logs[key] = { v: null, skip: false, note: '', ...old, ...patch, t: Date.now() };
  save(); render();
  const after = C.dayScore(st, d);
  if (g.type === 'stage') {
    const s = C.stageInfo(st, g);
    if (s.passed > stageBefore) { buzz([40, 60, 40]); return toast(s.done ? `${g.name}, 최종 목표에 도달했어요!` : `${s.passed}단계 통과! 다음은 ${fmt(s.next)}${g.unit}`); }
  } else if (after.due && after.done === after.due && before.done < before.due) { buzz([40, 60, 40]); return toast(d === today ? '오늘 목표를 모두 달성했어요!' : '이날 목표를 모두 달성했어요!'); }
  if (undo) toast('기록했어요', () => { st.logs[key] = { v: null, skip: false, note: '', ...old, t: Date.now() }; save(); render(); });
}
const buzz = (p) => navigator.vibrate?.(p);
const elapsed = () => (local.timer ? Math.floor((Date.now() - local.timer.at) / 6e4) : 0);
function stopTimer() {
  const { gid, date: d } = local.timer, m = elapsed();
  local.timer = null; saveLocal();
  if (m < 1) { render(); return toast('1분이 안 되어 기록하지 않았어요'); }
  setLog(gid, d, { v: C.round((C.getLog(st, gid, d).v || 0) + m), skip: false });
  toast(`${m}분을 기록했어요`);
}

/* ---------- 화면 ---------- */
const freqText = (g) => {
  if (g.freq.kind === 'week') return `주 ${g.freq.times}회`;
  const d = g.freq.days;
  if (d.length === 7) return '매일';
  if (d.length === 5 && !d.includes(0) && !d.includes(6)) return '평일';
  if (d.length === 2 && d.includes(0) && d.includes(6)) return '주말';
  return [1, 2, 3, 4, 5, 6, 0].filter((x) => d.includes(x)).map((x) => C.DAY_NAMES[x]).join('·');
};
const ring = (r) => `<svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.5"/><circle class="on" cx="18" cy="18" r="15.5" pathLength="100" stroke-dasharray="${Math.round((r || 0) * 100)} 100"/></svg>`;

function card(g) {
  const log = C.getLog(st, g.id, date), done = C.isDone(g, log), v = log.v || 0;
  const s = C.streak(st, g, today), running = local.timer?.gid === g.id;
  const over = g.type === 'limit' && v > g.target;
  const p = log.skip ? 0 : g.type === 'check' ? (done ? 1 : 0) : g.target ? Math.min(1, v / g.target) : (v ? 1 : 0);
  let sub = '';
  if (log.skip) sub = '휴식';
  else if (g.type === 'check') sub = g.cue || freqText(g);
  else if (g.type === 'limit') sub = log.v == null ? `${fmt(g.target)}${g.unit} 이하` : `${fmt(v)} / 최대 ${fmt(g.target)}${g.unit}${over ? ' · 넘었어요' : ''}`;
  else sub = `${fmt(v)} / ${fmt(g.target)}${g.unit}`;
  if (g.freq.kind === 'week') sub += ` · 이번 주 ${C.weekCount(st, g, date)}/${g.freq.times}`;
  if (s.now > 1) sub += ` · ${s.now}${s.unit} 연속`;
  let btn;
  if (g.type === 'check') btn = `<button class="act ${done ? 'done' : ''}" data-act="toggle" data-id="${g.id}" aria-pressed="${done}" aria-label="${esc(g.name)} 완료">✓</button>`;
  else if (g.type === 'time') btn = `<button class="act ${running ? 'run' : done ? 'done' : ''}" data-act="timer" data-id="${g.id}" aria-label="${esc(g.name)} 타이머 ${running ? '멈추기' : '시작'}">${running ? `${elapsed()}분` : done ? '✓' : '▶'}</button>`;
  else btn = `<button class="act ${done && g.type === 'amount' ? 'done' : ''}" data-act="add" data-id="${g.id}" aria-label="${esc(g.name)} ${fmt(g.step)}${esc(g.unit)} 더하기">+${fmt(g.step)}</button>`;
  return `<li class="card ${done && !log.skip && g.type !== 'limit' ? 'is-done' : ''} ${over ? 'is-over' : ''}" style="--c:${g.color};--p:${p}">
    <button class="open" data-act="detail" data-id="${g.id}"><span class="emoji">${esc(g.emoji)}</span><span class="txt"><b>${esc(g.name)}</b><small>${esc(sub)}</small></span></button>${btn}</li>`;
}

function viewToday() {
  const w = C.weekStart(date), sc = C.dayScore(st, date);
  const goals = C.activeGoals(st).filter((g) => g.type !== 'stage' && C.isDue(g, date));
  const stages = C.activeGoals(st).filter((g) => g.type === 'stage' && C.inPeriod(g, date));
  const strip = ALL.map((i) => {
    const d = C.addDays(w, i), s = C.dayScore(st, d), f = d > today;
    return `<button data-act="day" data-d="${d}" ${f ? 'disabled' : ''} class="${d === date ? 'sel' : ''} ${d === today ? 'now' : ''}" aria-label="${md(d)} ${s.rate == null ? '' : pct(s.rate)}"><small>${C.DAY_NAMES[C.toDate(d).getDay()]}</small><span>${ring(f ? 0 : s.rate)}<i>${C.toDate(d).getDate()}</i></span></button>`;
  }).join('');
  const missed = date === today ? C.remindersFor(st, today).filter((r) => r.time <= C.hm()) : [];
  const names = [...new Set(missed.map((r) => r.name))];
  let body;
  if (!C.activeGoals(st).length) body = `<section class="empty"><h2>첫 목표를 골라 보세요</h2><p>작게 시작할수록 오래 갑니다. 고른 뒤에 양과 알람을 바꿀 수 있어요.</p>${templates()}</section>`;
  else body = `${names.length ? `<p class="note">알람 시간이 지난 목표: ${esc(names.join(', '))}</p>` : ''}
    ${goals.length ? `<ul class="cards">${goals.map(card).join('')}</ul>` : '<p class="note">이날 할 목표가 없어요.</p>'}
    ${stages.length ? `<h2 class="sec">단계 목표</h2><ul class="cards">${stages.map((g) => {
    const s = C.stageInfo(st, g, today), log = C.getLog(st, g.id, date);
    return `<li class="card" style="--c:${g.color};--p:${s.progress}"><button class="open" data-act="detail" data-id="${g.id}"><span class="emoji">${esc(g.emoji)}</span><span class="txt"><b>${esc(g.name)}</b><small>${s.done ? '최종 목표 도달' : `현재 ${fmt(s.cur)}${esc(g.unit)} · 다음 단계 ${fmt(s.next)}${esc(g.unit)}`}</small></span></button><button class="act wide ${log.v != null ? 'done' : ''}" data-act="detail" data-id="${g.id}">${log.v != null ? '기록함' : '기록'}</button></li>`;
  }).join('')}</ul>` : ''}`;
  return `<header><div><h1>${date === today ? '오늘' : md(date)}</h1><p>${sc.due ? `${sc.due}개 중 ${sc.done}개 달성` : md(date)}</p></div>${syncChip()}</header>
    <div class="strip"><button data-act="week" data-n="-7" aria-label="지난주">‹</button><div>${strip}</div><button data-act="week" data-n="7" aria-label="다음 주" ${C.addDays(w, 7) > today ? 'disabled' : ''}>›</button></div>${body}`;
}
const syncChip = () => (local.connected ? `<button class="chip" data-act="sync">${syncing ? '동기화 중' : local.dirty ? '드라이브에 저장' : '저장됨'}</button>` : '');
const templates = () => `<div class="tpl">${TEMPLATES.map((t, i) => `<button data-act="tpl" data-i="${i}"><span>${t.emoji}</span>${t.name}</button>`).join('')}</div>`;

// 계단 그림: 한 칸이 한 단계다. 단계가 많으면 현재 위치 주변만 보여 준다.
function stairs(g, s) {
  const n = s.points.length, max = 8, from = n <= max ? 0 : Math.max(0, Math.min(n - max, s.passed - 3)), part = s.points.slice(from, from + max);
  const W = 320 / part.length;
  return `<svg class="stairs" viewBox="0 0 320 128" role="img" aria-label="${n}단계 중 ${s.passed}단계 통과">${part.map((p, i) => {
    const h = 22 + (i + 1) * (74 / part.length), k = from + i, on = k < s.passed;
    return `<rect x="${i * W + 1}" y="${128 - h}" width="${W - 2}" height="${h}" rx="3" class="${on ? 'on' : k === s.passed ? 'next' : ''}"/><text x="${i * W + W / 2}" y="${128 - h - 6}" class="${k === s.passed ? 'b' : ''}">${fmt(p)}</text>`;
  }).join('')}</svg>`;
}
function line(g, s) {
  const pts = [{ date: g.start < (s.ms[0]?.date ?? g.start) ? g.start : s.ms[0].date, v: g.from }, ...s.ms].slice(-60);
  const a = pts[0].date, span = Math.max(1, C.dayDiff(a, pts[pts.length - 1].date));
  const vs = pts.map((p) => p.v), lo = Math.min(...vs), hi = Math.max(...vs), r = hi - lo || 1;
  const xy = pts.map((p) => [8 + (C.dayDiff(a, p.date) / span) * 304, 12 + ((hi - p.v) / r) * 66]);
  const [ex, ey] = xy[xy.length - 1];
  return `<svg class="line" viewBox="0 0 320 108" role="img" aria-label="${fmt(pts[0].v)}에서 ${fmt(s.cur)}까지 변화"><path d="M${xy.map((p) => p.map((n) => n.toFixed(1)).join(' ')).join('L')}"/><circle cx="${ex}" cy="${ey}" r="4"/><text x="8" y="102">${md(a)} · ${fmt(pts[0].v)}</text><text x="312" y="102" text-anchor="end">${md(pts[pts.length - 1].date)} · ${fmt(s.cur)}${esc(g.unit)}</text></svg>`;
}
function stageFacts(g, s) {
  const f = [`전체 ${s.points.length}단계 중 ${s.passed}단계 통과`];
  if (!s.done) f.push(`최종 ${fmt(g.to)}${g.unit}까지 ${fmt(s.left)}${g.unit}`);
  if (s.daysLeft != null) f.push(s.daysLeft >= 0 ? `D-${s.daysLeft || 'day'}` : `목표일 ${-s.daysLeft}일 지남`);
  if (s.perWeek && !s.done) f.push(`기한에 맞추려면 매주 ${fmt(s.perWeek)}${g.unit}`);
  if (s.eta) f.push(`지금 속도면 ${s.eta.replaceAll('-', '.')} 도달`);
  return f.map((x) => `<li>${esc(x)}</li>`).join('');
}
function viewStages() {
  const gs = C.activeGoals(st).filter((g) => g.type === 'stage');
  return `<header><div><h1>단계 목표</h1><p>큰 목표를 한 칸씩 올라가요</p></div></header>
  ${gs.map((g) => { const s = C.stageInfo(st, g, today); return `<button class="panel stage" style="--c:${g.color}" data-act="detail" data-id="${g.id}"><span class="ph"><span class="emoji">${esc(g.emoji)}</span><b>${esc(g.name)}</b><em>${pct(s.progress)}</em></span>${stairs(g, s)}<ul class="facts">${stageFacts(g, s)}</ul></button>`; }).join('')
    || '<section class="empty"><h2>아직 단계 목표가 없어요</h2><p>체중, 저축, 자격증 진도처럼 숫자가 움직이는 큰 목표를 넣어 보세요. 시작값과 최종값을 적으면 작은 단계로 나눠 드려요.</p><button class="primary" data-act="new" data-type="stage">단계 목표 만들기</button></section>'}`;
}

function heat(fn, weeks = 15) {
  const s = C.addDays(C.weekStart(today), -(weeks - 1) * 7);
  let out = '';
  for (let i = 0; i < weeks * 7; i++) {
    const d = C.addDays(s, i); if (d > today) break;
    const r = fn(d);
    out += `<i class="${r === 'skip' ? 'skip' : ''}" style="--o:${r == null || r === 'skip' ? 0 : r === 0 ? 0 : 0.25 + r * 0.75}" title="${md(d)}"></i>`;
  }
  return `<div class="heat" style="--w:${weeks}" role="img" aria-label="최근 ${weeks}주 달성 기록">${out}</div><div class="hcap"><span>${md(s)}</span><span>오늘</span></div>`;
}
function viewStats() {
  const gs = C.activeGoals(st).filter((g) => g.type !== 'stage');
  const last = (n, off = 0) => { let a = 0, b = 0; for (let i = 0; i < n; i++) { const s = C.dayScore(st, C.addDays(today, -i - off)); a += s.done; b += s.due; } return b ? a / b : null; };
  const wk = last(7), prev = last(7, 7), total = Object.entries(st.logs).filter(([k, l]) => { const g = goal(k.split('|')[0]); return g && g.type !== 'stage' && C.isDone(g, l); }).length;
  const best = Math.max(0, ...gs.filter((g) => g.freq.kind === 'days').map((g) => C.streak(st, g, today).best));
  const passed = C.activeGoals(st).filter((g) => g.type === 'stage').reduce((n, g) => n + C.stageInfo(st, g).passed, 0);
  const badges = [['첫 달성', total >= 1], ['3일 연속', best >= 3], ['7일 연속', best >= 7], ['30일 연속', best >= 30], ['100일 연속', best >= 100], ['50번 달성', total >= 50], ['300번 달성', total >= 300], ['첫 단계 통과', passed >= 1]];
  if (!C.activeGoals(st).length) return '<header><div><h1>통계</h1></div></header><section class="empty"><h2>아직 보여 줄 기록이 없어요</h2><p>목표를 만들고 체크하면 달성률과 연속 기록이 여기에 쌓여요.</p></section>';
  const diff = wk != null && prev != null ? Math.round((wk - prev) * 100) : null;
  return `<header><div><h1>통계</h1><p>최근 7일 달성률 ${pct(wk)}${diff == null ? '' : diff === 0 ? ', 그 전 주와 같아요' : `, 그 전 주보다 ${Math.abs(diff)}%p ${diff > 0 ? '높아요' : '낮아요'}`}</p></div></header>
  <section class="panel"><h2>매일의 달성률</h2>${heat((d) => C.dayScore(st, d).rate)}</section>
  <section class="panel"><h2>목표별 최근 30일</h2>${gs.map((g) => { const r = C.rate(st, g, 30, today), s = C.streak(st, g, today); return `<button class="row" data-act="detail" data-id="${g.id}" style="--c:${g.color}"><span class="emoji">${esc(g.emoji)}</span><span class="grow"><b>${esc(g.name)}</b><span class="bar"><i style="width:${Math.round((r || 0) * 100)}%"></i></span><small>지금 ${s.now}${s.unit} 연속 · 최고 ${s.best}${s.unit}</small></span><em>${pct(r)}</em></button>`; }).join('') || '<p class="hint">매일 하는 목표를 추가하면 보여요.</p>'}</section>
  <section class="panel"><h2>배지</h2><ul class="badges">${badges.map(([n, ok]) => `<li class="${ok ? 'on' : ''}">${n}${ok ? '' : '<span class="sr"> (아직)</span>'}</li>`).join('')}</ul></section>`;
}

// 설치 앱에서만 보이는 알람·위젯 설정
function nativePanels() {
  const n = Native.info();
  return `${n.version < LATEST_APK ? `<section class="panel"><h2>새 설치 파일</h2><p>알람·위젯 기능이 새로워졌어요. 지금 앱 위에 그대로 설치하면 기록은 유지돼요.</p><a class="primary" href="${APK_URL}">내려받기</a></section>` : ''}
  <section class="panel"><h2>알람</h2>
    ${n.notif ? '<p>앱을 닫아 두어도 정해진 시각에 울려요.</p>' : '<p>알림을 허용해야 알람이 울려요.</p><div class="btns"><button class="primary" data-act="notif">알림 허용</button><button class="ghost" data-act="nset" data-k="notif">휴대폰 설정 열기</button></div>'}
    ${n.exact ? '' : '<p>정확한 시각에 울리려면 알람 권한이 필요해요.</p><button class="ghost" data-act="nset" data-k="exact">알람 권한 열기</button>'}
    ${n.full ? '' : '<p>잠금 화면에 크게 띄우려면 전체 화면 알림을 허용해 주세요.</p><button class="ghost" data-act="nset" data-k="full">전체 화면 알림 허용</button>'}
    <div class="seg" role="group" aria-label="알람 소리">${[['1', '1분 동안 울리기'], ['', '한 번만 울리기']].map(([k, t]) => `<button data-act="nloop" data-k="${k}" aria-pressed="${n.loop === !!k}">${t}</button>`).join('')}</div></section>
  <section class="panel"><h2>홈 화면 위젯</h2><p>오늘 할 목표를 홈 화면에서 보고 바로 체크해요.</p>${n.canPin ? '<button class="primary" data-act="npin">위젯 추가</button>' : '<p class="hint">홈 화면 빈 곳을 길게 눌러 위젯에서 목표달성을 고르세요.</p>'}</section>`;
}

function viewSettings() {
  const perm = 'Notification' in window ? Notification.permission : 'none';
  const arch = st.goals.filter((g) => !g.deleted && g.archived);
  const app = matchMedia('(display-mode: standalone)').matches;
  return `<header><div><h1>설정</h1></div></header>
  ${Native.isNative ? nativePanels() : `${app ? '' : `<section class="panel"><h2>홈 화면에 설치</h2>${installEvt ? '<button class="primary" data-act="install">앱 설치</button>' : '<p>크롬 오른쪽 위 ⋮ 메뉴에서 <b>홈 화면에 추가</b>를 누르면 앱처럼 열려요.</p>'}</section>`}
  <section class="panel"><h2>안드로이드 설치 앱</h2><p>닫아 두어도 울리는 알람과 홈 화면 위젯을 쓸 수 있어요. 지금 기록은 <b>드라이브 등으로 보내기</b>에서 <b>목표달성</b>을 고르면 옮겨져요.</p><a class="ghost" href="${APK_URL}">설치 파일 내려받기</a></section>
  <section class="panel"><h2>알람</h2>
    ${perm === 'granted' ? '<p>알림이 켜져 있어요.</p><button class="ghost" data-act="testnotif">알림 시험하기</button>' : perm === 'denied' ? '<p>알림이 차단돼 있어요. 휴대폰 설정에서 이 앱의 알림을 허용해 주세요.</p>' : perm === 'none' ? '<p>이 브라우저는 알림을 지원하지 않아요.</p>' : '<button class="primary" data-act="notif">알림 켜기</button>'}
    <p class="hint">이 앱의 알람은 앱이 열려 있을 때 울려요. 앱을 닫아도 정해진 시각에 울리게 하려면 목표를 열고 <b>구글 캘린더에 알람 등록</b>을 눌러 주세요.</p></section>`}
  <section class="panel"><h2>구글 드라이브</h2>
    ${local.connected ? `<p>${local.lastSync ? `마지막 동기화 ${new Date(local.lastSync).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })}` : '아직 동기화하지 않았어요.'}</p><div class="btns"><button class="primary" data-act="sync">${syncing ? '동기화 중' : '지금 동기화'}</button><button class="ghost" data-act="disconnect">연결 끊기</button></div>${Native.isNative ? '' : '<p class="hint">연결한 뒤 약 1시간은 바꿀 때마다 저장돼요. 그 뒤에는 오늘 화면의 <b>드라이브에 저장</b>을 한 번 누르면 이어져요.</p>'}`
    : Native.isNative ? '<p>한 번 연결하면 바꿀 때마다 저장돼요. 처음에는 구글에 이 앱을 등록해야 해요.</p><div class="btns"><button class="primary" data-act="sync">드라이브 연결</button><a class="ghost" href="https://github.com/todayplus/goal-checker#설치-앱에서-드라이브-연결">등록하는 방법</a></div>' : `<label>구글 클라이언트 ID<input id="cid" value="${esc(local.clientId)}" placeholder="…apps.googleusercontent.com" autocomplete="off" autocapitalize="off" spellcheck="false"></label><div class="btns"><button class="primary" data-act="connect">드라이브 연결</button><a class="ghost" href="https://github.com/todayplus/goal-checker#구글-드라이브-연결" target="_blank" rel="noopener">ID 만드는 방법</a></div>`}
    </section>
  <section class="panel"><h2>백업 파일</h2><p>연결 없이도 파일을 공유해 드라이브에 저장할 수 있어요.</p><div class="btns"><button class="ghost" data-act="share">드라이브 등으로 보내기</button><button class="ghost" data-act="export">파일로 저장</button><button class="ghost" data-act="import">불러오기</button><button class="ghost" data-act="csv">엑셀용 CSV</button></div></section>
  <section class="panel"><h2>화면</h2><div class="seg" role="group" aria-label="화면 밝기">${[['auto', '자동'], ['light', '밝게'], ['dark', '어둡게']].map(([k, n]) => `<button data-act="theme" data-k="${k}" aria-pressed="${local.theme === k}">${n}</button>`).join('')}</div></section>
  ${arch.length ? `<section class="panel"><h2>보관한 목표</h2>${arch.map((g) => `<div class="row"><span class="emoji">${esc(g.emoji)}</span><span class="grow"><b>${esc(g.name)}</b></span><button class="ghost" data-act="restore" data-id="${g.id}">되살리기</button></div>`).join('')}</section>` : ''}
  <section class="panel"><h2>앱 정보</h2><p>버전 ${VERSION}. 새 버전이 올라오면 저절로 바뀌어요.</p><p class="hint">목표와 기록은 이 휴대폰의 브라우저에만 저장돼요. 직접 연결한 드라이브 말고는 어디에도 보내지 않아요.</p><div class="btns"><button class="ghost" data-act="update">업데이트 확인</button><button class="ghost danger" data-act="reset">모든 자료 지우기</button></div></section>`;
}

function render() {
  const f = document.activeElement?.id === 'cid' ? $('#cid').value : null;
  $('#view').innerHTML = { today: viewToday, stages: viewStages, stats: viewStats, settings: viewSettings }[tab]();
  if (f != null && $('#cid')) $('#cid').value = f;
  $('#tabs').innerHTML = [['today', '오늘', 'M5 12l5 5L20 7'], ['stages', '단계', 'M3 20h5v-5h5v-5h5V5h3'], ['stats', '통계', 'M5 20v-7M12 20V5M19 20v-10'], ['settings', '설정', 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4']]
    .map(([k, n, p]) => `<button data-act="tab" data-k="${k}" ${tab === k ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${p}"/></svg>${n}</button>`).join('');
  $('#fab').hidden = tab === 'settings';
  document.documentElement.dataset.theme = local.theme;
  if (sheet?.kind === 'detail') drawDetail();
}

/* ---------- 상세 ---------- */
function openSheet(s) { sheet = s; s.kind === 'detail' ? drawDetail() : drawForm(); const d = $('#sheet'); if (!d.open) d.showModal(); d.scrollTop = 0; }
const closeSheet = () => $('#sheet').close();

function drawDetail() {
  const g = goal(sheet.id); if (!g) return closeSheet();
  const log = C.getLog(st, g.id, date), stg = g.type === 'stage', s = stg ? C.stageInfo(st, g, today) : null, sk = stg ? null : C.streak(st, g, today);
  const running = local.timer?.gid === g.id;
  const dn = $('#sheet'), noteOpen = document.activeElement?.id === 'dnote' ? $('#dnote').value : null;
  dn.style.setProperty('--c', g.color);
  dn.innerHTML = `<div class="sh"><h2><span class="emoji">${esc(g.emoji)}</span>${esc(g.name)}</h2><button class="x" data-act="close" aria-label="닫기">✕</button></div>
  <p class="meta">${esc([freqText(g), g.type === 'check' || stg ? '' : `${g.type === 'limit' ? '최대 ' : ''}${fmt(g.target)}${g.unit}`, g.end ? `${g.end.replaceAll('-', '.')}까지` : ''].filter(Boolean).join(' · '))}${g.cue ? `<br>${esc(g.cue)}` : ''}</p>
  <h3>${date === today ? '오늘' : md(date)} 기록</h3>
  ${g.type === 'check' ? `<button class="primary big" data-act="toggle" data-id="${g.id}">${C.isDone(g, log) ? '완료 취소' : '완료하기'}</button>`
    : `<div class="num">${stg ? '' : `<button data-act="sub" data-id="${g.id}" aria-label="빼기">−</button>`}<label><span class="sr">${esc(g.unit || '값')}</span><input id="dval" type="number" inputmode="decimal" step="any" value="${log.v ?? ''}" placeholder="${stg ? fmt(s.cur) : '0'}"></label><b>${esc(g.unit)}</b>${stg ? '' : `<button data-act="add" data-id="${g.id}" aria-label="더하기">+</button>`}<button class="primary" data-act="setval" data-id="${g.id}">저장</button></div>`}
  ${g.type === 'time' ? `<button class="ghost big" data-act="timer" data-id="${g.id}">${running ? `타이머 멈추기 (${elapsed()}분)` : '타이머 시작'}</button>` : ''}
  <div class="btns">${stg ? '' : `<button class="ghost" data-act="skip" data-id="${g.id}" aria-pressed="${!!log.skip}">${log.skip ? '휴식 취소' : '이날은 휴식'}</button>`}${g.type === 'limit' && log.v == null ? `<button class="ghost" data-act="zero" data-id="${g.id}">하나도 안 했어요 (0 기록)</button>` : ''}${log.v != null ? `<button class="ghost" data-act="clear" data-id="${g.id}">기록 지우기</button>` : ''}</div>
  <label>메모<textarea id="dnote" rows="2" maxlength="500" placeholder="잘된 점, 어려웠던 점">${esc(noteOpen ?? log.note ?? '')}</textarea></label>
  ${stg ? `<h3>진행</h3>${stairs(g, s)}<ul class="facts">${stageFacts(g, s)}</ul>${s.ms.some((m) => m.date > g.start) ? line(g, s) : ''}`
    : `<h3>최근 기록</h3><p class="meta">지금 ${sk.now}${sk.unit} 연속 · 최고 ${sk.best}${sk.unit} · 30일 달성률 ${pct(C.rate(st, g, 30, today))}</p>${heat((d) => { const l = C.getLog(st, g.id, d); return l.skip ? 'skip' : C.isDone(g, l) ? 1 : l.v && g.type !== 'limit' ? Math.min(0.6, (l.v / g.target) * 0.6) : 0; })}`}
  ${g.reminders.length && Native.isNative ? `<h3>알람</h3><p class="meta">${g.reminders.join(', ')}</p>` : g.reminders.length ? `<h3>알람</h3><p class="hint">앱을 닫아 둬도 울리게 하려면 캘린더에 등록하세요. 캘린더 화면에서 <b>저장</b>을 눌러야 끝나요.</p>${g.reminders.map((t) => `<a class="ghost big" target="_blank" rel="noopener" href="${esc(C.calendarUrl(g, t, location.origin + location.pathname, today))}">${t} 구글 캘린더에 알람 등록</a>`).join('')}` : ''}
  <div class="btns foot"><button class="ghost" data-act="edit" data-id="${g.id}">수정</button><button class="ghost" data-act="up" data-id="${g.id}">위로</button><button class="ghost" data-act="down" data-id="${g.id}">아래로</button><button class="ghost" data-act="archive" data-id="${g.id}">보관</button></div>`;
  if (noteOpen != null) $('#dnote').focus();
}

/* ---------- 만들기·수정 ---------- */
function openForm(base = {}, id = null) {
  openSheet({ kind: 'form', id, d: { name: '', emoji: '🎯', color: COLORS[0][0], type: 'check', unit: '', target: null, step: null, from: null, to: null, size: null, freq: { kind: 'days', days: [...ALL], times: 3 }, reminders: [], cue: '', start: today, end: null, ...structuredClone(base), ...(base.freq ? { freq: { days: [...ALL], times: 3, ...structuredClone(base.freq) } } : {}) } });
}
function readForm() {
  const d = sheet.d, v = (id) => $('#' + id)?.value.trim(), n = (id) => { const x = v(id); return x ? Number(x) : null; };
  if (v('fname') == null) return d;
  d.name = v('fname'); d.cue = v('fcue'); d.start = v('fstart') || today; d.end = v('fend') || null;
  if ($('#funit')) d.unit = v('funit');
  if ($('#ftarget')) { d.target = n('ftarget'); d.step = n('fstep'); }
  if ($('#ffrom')) { d.from = n('ffrom'); d.to = n('fto'); d.size = n('fsize'); }
  if ($('#ftimes')) d.freq.times = Number(v('ftimes'));
  return d;
}
function drawForm() {
  const d = sheet.d, y = $('#sheet').scrollTop;
  $('#sheet').style.setProperty('--c', d.color);
  const numIn = (id, label, val, ph) => `<label>${label}<input id="${id}" type="number" inputmode="decimal" step="any" value="${val ?? ''}" placeholder="${ph}"></label>`;
  $('#sheet').innerHTML = `<div class="sh"><h2>${sheet.id ? '목표 수정' : '새 목표'}</h2><button class="x" data-act="close" aria-label="닫기">✕</button></div>
  ${sheet.id || sheet.picked ? '' : `<p class="meta">자주 쓰는 목표에서 고르거나 직접 적어 주세요.</p>${templates()}`}
  <label>목표 이름<input id="fname" maxlength="60" value="${esc(d.name)}" placeholder="예: 저녁 먹고 걷기" autocomplete="off"></label>
  <fieldset><legend>방식</legend><div class="types">${Object.entries(TYPE).map(([k, [n, h]]) => `<button data-act="ftype" data-k="${k}" aria-pressed="${d.type === k}" ${sheet.id && (k === 'stage') !== (d.type === 'stage') ? 'disabled' : ''}><b>${n}</b><small>${h}</small></button>`).join('')}</div></fieldset>
  ${d.type === 'stage' ? `<div class="grid">${numIn('ffrom', '시작값', d.from, '152')}${numIn('fto', '최종 목표값', d.to, '98')}${numIn('fsize', '한 단계 크기', d.size, '5')}<label>단위<input id="funit" maxlength="10" value="${esc(d.unit)}" placeholder="kg"></label></div>`
    : d.type === 'check' ? '' : `<div class="grid">${numIn('ftarget', d.type === 'limit' ? '하루 최대' : '하루 목표량', d.target, d.type === 'time' ? '30' : '8')}${d.type === 'time' ? '' : `<label>단위<input id="funit" maxlength="10" value="${esc(d.unit)}" placeholder="잔"></label>`}${numIn('fstep', '한 번에 더할 양', d.step, '1')}</div>`}
  <fieldset><legend>반복</legend><div class="seg">${[['days', '요일마다'], ...(d.type === 'stage' ? [] : [['week', '주 n회']])].map(([k, n]) => `<button data-act="fkind" data-k="${k}" aria-pressed="${d.freq.kind === k}">${n}</button>`).join('')}</div>
  ${d.freq.kind === 'days' ? `<div class="days">${[1, 2, 3, 4, 5, 6, 0].map((i) => `<button data-act="fday" data-i="${i}" aria-pressed="${d.freq.days.includes(i)}">${C.DAY_NAMES[i]}</button>`).join('')}</div>` : `<label>일주일에<select id="ftimes">${[1, 2, 3, 4, 5, 6, 7].map((i) => `<option value="${i}" ${d.freq.times === i ? 'selected' : ''}>${i}회</option>`).join('')}</select></label>`}</fieldset>
  <fieldset><legend>알람</legend><div class="rem">${d.reminders.map((t) => `<button data-act="frdel" data-t="${t}" aria-label="${t} 알람 지우기">${t} ✕</button>`).join('')}<input id="frem" type="time" aria-label="알람 시각"><button class="ghost" data-act="fradd">추가</button></div></fieldset>
  <label>언제, 어디서 할까요? <small>정해 두면 실천하기 쉬워요</small><input id="fcue" maxlength="100" value="${esc(d.cue)}" placeholder="예: 저녁 먹고 나면 집 앞 공원에서"></label>
  <div class="grid"><label>시작일<input id="fstart" type="date" value="${d.start}"></label><label>목표일 (선택)<input id="fend" type="date" value="${d.end || ''}"></label></div>
  <fieldset><legend>아이콘과 색</legend><div class="pick">${[...new Set([d.emoji, ...EMOJI])].map((e) => `<button data-act="femoji" data-e="${esc(e)}" aria-pressed="${d.emoji === e}">${esc(e)}</button>`).join('')}</div><div class="pick">${COLORS.map(([c, n]) => `<button class="sw" style="--s:${c}" data-act="fcolor" data-c="${c}" aria-label="${n}" aria-pressed="${d.color === c}"></button>`).join('')}</div></fieldset>
  <p id="ferr" role="alert"></p>
  <button class="primary big" data-act="fsave">${sheet.id ? '저장' : '목표 만들기'}</button>
  ${sheet.id ? `<button class="ghost big danger" data-act="fdel">목표 삭제</button>` : ''}`;
  $('#sheet').scrollTop = y;
}
function saveForm() {
  const d = readForm();
  const pendingTime = $('#frem').value;
  if (pendingTime && !d.reminders.includes(pendingTime)) d.reminders.push(pendingTime);
  d.reminders.sort();
  const bad = (m) => { $('#ferr').textContent = m; $('#ferr').scrollIntoView({ block: 'center' }); };
  if (!d.name) return bad('목표 이름을 적어 주세요.');
  if (d.end && d.end < d.start) return bad('목표일이 시작일보다 빨라요.');
  if (d.freq.kind === 'days' && !d.freq.days.length) return bad('요일을 하나 이상 골라 주세요.');
  if (d.type === 'stage') {
    if (d.from == null || d.to == null || d.from === d.to) return bad('시작값과 최종 목표값을 서로 다르게 적어 주세요.');
    if (!(d.size > 0)) return bad('한 단계 크기를 0보다 크게 적어 주세요.');
    if (Math.abs(d.to - d.from) / d.size > 60) return bad('단계가 60개를 넘어요. 한 단계 크기를 키워 주세요.');
    d.freq.kind = 'days';
  } else if (d.type !== 'check' && !(d.type === 'limit' ? d.target >= 0 && d.target != null : d.target > 0)) return bad('하루 목표량을 적어 주세요.');
  if (d.type === 'time') d.unit = '분';
  if (d.type === 'check') { d.target = 1; d.unit = ''; }
  if (!(d.step > 0)) d.step = 1;
  const old = sheet.id && goal(sheet.id);
  const g = { ...d, target: d.target ?? 1, id: old?.id || crypto.randomUUID(), archived: false, order: old?.order ?? Math.max(0, ...st.goals.map((x) => x.order || 0)) + 1, updatedAt: Date.now() };
  g.freq = g.freq.kind === 'week' ? { kind: 'week', times: g.freq.times } : { kind: 'days', days: g.freq.days };
  if (old) st.goals[st.goals.indexOf(old)] = g; else st.goals.push(g);
  closeSheet(); save();
  if (!old && g.type === 'stage') tab = 'stages';
  render();
  if (g.reminders.length && Native.isNative && !Native.info().notif) askNotif();
  else if (g.reminders.length && 'Notification' in window && Notification.permission === 'default') askNotif();
  if (!old) toast(g.reminders.length && !Native.isNative ? '만들었어요. 목표를 열면 캘린더 알람도 등록할 수 있어요' : '목표를 만들었어요');
  else toast('저장했어요');
}
const touch = (g, p) => { Object.assign(g, p, { updatedAt: Date.now() }); save(); render(); };
function move(g, n) {
  const l = C.activeGoals(st).filter((x) => (x.type === 'stage') === (g.type === 'stage')), o = l[l.indexOf(g) + n];
  if (!o) return;
  [g.order, o.order] = [o.order, g.order]; g.updatedAt = o.updatedAt = Date.now(); save(); render(); toast('순서를 바꿨어요');
}

/* ---------- 알람 ---------- */
async function askNotif() {
  if (Native.isNative) return Native.call('askNotif');
  const p = await Notification.requestPermission();
  if (p === 'granted') registerPeriodic();
  render();
}
async function registerPeriodic() { try { const r = await navigator.serviceWorker.ready; await r.periodicSync?.register('daily', { minInterval: 6 * 36e5 }); } catch { /* 설치 전이거나 브라우저가 허용하지 않음 */ } }
let audio;
function beep() {
  try {
    audio ||= new AudioContext(); audio.resume();
    [0, 0.25, 0.5, 1, 1.25, 1.5].forEach((t) => { const o = audio.createOscillator(), v = audio.createGain(); o.frequency.value = 880; o.connect(v).connect(audio.destination); const s = audio.currentTime + t; v.gain.setValueAtTime(0.25, s); v.gain.exponentialRampToValueAtTime(0.001, s + 0.2); o.start(s); o.stop(s + 0.2); });
  } catch { /* 소리를 낼 수 없으면 진동과 화면만 쓴다 */ }
}
const alarms = [];
async function ring1(r) {
  alarms.push(r); buzz([300, 150, 300, 150, 300]); beep(); drawAlarm();
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted') (await navigator.serviceWorker?.ready)?.showNotification(`${r.emoji} ${r.name}`, { body: r.cue || '목표를 실천할 시간이에요.', tag: r.id, icon: 'icons/icon-192.png', badge: 'icons/badge.png', vibrate: [300, 150, 300], requireInteraction: true, data: { gid: r.gid, date: today }, actions: goal(r.gid)?.type === 'check' ? [{ action: 'done', title: '완료' }] : [] });
}
function drawAlarm() {
  const r = alarms[0], d = $('#alarm');
  if (!r) { if (d.open) d.close(); return; }
  d.innerHTML = `<span class="emoji">${esc(r.emoji)}</span><h2>${esc(r.name)}</h2><p>${esc(r.cue || '목표를 실천할 시간이에요.')}</p><button class="primary big" data-act="aopen">${goal(r.gid)?.type === 'check' ? '완료' : '기록하기'}</button><div class="btns"><button class="ghost" data-act="asnooze">10분 뒤 다시</button><button class="ghost" data-act="aclose">닫기</button></div>`;
  if (!d.open) d.showModal();
}
function tick() {
  const now = new Date(), t = C.ymd(now);
  if (t !== today) { if (date === today) date = t; today = t; local.fired = {}; render(); }
  if (local.timer) document.querySelectorAll('.act.run').forEach((b) => { b.textContent = `${elapsed()}분`; });
  const cur = now.getHours() * 60 + now.getMinutes();
  let hit = false;
  if (Native.isNative) return; // 설치 앱에서는 시스템 알람이 대신 울린다.
  for (const r of C.remindersFor(st, today)) {
    const [h, m] = r.time.split(':').map(Number), late = cur - (h * 60 + m);
    if (late < 0 || late > 10 || local.fired[r.id]) continue;
    local.fired[r.id] = 1; hit = true; ring1(r);
  }
  for (const s of local.snooze.filter((x) => x.at <= Date.now())) {
    local.snooze = local.snooze.filter((x) => x !== s); hit = true;
    const due = C.remindersFor(st, today).find((r) => r.gid === s.r.gid);
    if (due) ring1(s.r);
  }
  if (hit) saveLocal();
}

/* ---------- 백업·동기화 ---------- */
async function sync(quiet) {
  if (syncing) return;
  syncing = true;
  try {
    // 팝업이 막히지 않도록 누른 직후 바로 로그인 창을 연다.
    if (!Drive.hasToken()) await Drive.signIn(local.clientId);
    render();
    let at;
    await Drive.sync((remote) => { if (remote) st = C.merge(st, C.clean(remote)); at = JSON.stringify(st); return st; });
    await DB.set('state', st);
    local.connected = true; local.lastSync = Date.now(); local.dirty = JSON.stringify(st) !== at;
    if (!quiet) toast('드라이브와 맞췄어요');
  } catch (e) { toast(e.message === 'Failed to fetch' ? '인터넷에 연결되지 않았습니다.' : e.message); }
  syncing = false; await saveLocal(); render();
}
const backup = () => JSON.stringify({ app: 'goal-support', ...st }, null, 1);
function download(name, text, type) {
  if (Native.isNative) return Native.call('save', name, text, type);
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); }
async function share() {
  // 안드로이드 크롬은 .json 공유를 막으므로 내용이 같은 .txt로 보낸다.
  if (Native.isNative) return Native.call('share', `목표달성서포트_${today}.txt`, backup(), 'text/plain');
  const f = new File([backup()], `목표달성서포트_${today}.txt`, { type: 'text/plain' });
  if (!navigator.canShare?.({ files: [f] })) { download(f.name, backup(), 'text/plain'); return toast('공유를 지원하지 않아 파일로 저장했어요'); }
  try { await navigator.share({ files: [f] }); } catch (e) { if (e.name !== 'AbortError') toast('공유하지 못했습니다. 파일로 저장을 써 주세요.'); }
}
async function importText(text) {
  try { st = C.merge(st, C.clean(JSON.parse(text))); await save(); render(); toast('백업을 합쳤어요'); }
  catch (e) { toast(e instanceof SyntaxError ? '이 앱의 백업 파일이 아닙니다.' : e.message); }
}
function importFile() {
  const i = document.createElement('input'); i.type = 'file'; i.accept = '.txt,.json,text/plain,application/json';
  i.onchange = async () => importText(await i.files[0].text());
  i.click();
}

/* ---------- 동작 연결 ---------- */
const arm = (b, msg) => { if (b.dataset.armed) return true; b.dataset.armed = 1; b.textContent = msg; setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; render(); } }, 4000); return false; };
const A = {
  tab: (b) => { tab = b.dataset.k; if (tab === 'today') date = today; render(); scrollTo(0, 0); },
  day: (b) => { date = b.dataset.d; render(); },
  week: (b) => { const d = C.addDays(date, Number(b.dataset.n)); date = d > today ? today : d; render(); },
  new: (b) => openForm(b.dataset.type ? { type: b.dataset.type } : {}),
  tpl: (b) => { openForm(TEMPLATES[b.dataset.i]); sheet.picked = true; drawForm(); },
  close: closeSheet,
  detail: (b) => openSheet({ kind: 'detail', id: b.dataset.id }),
  toggle: (b) => { const g = goal(b.dataset.id), on = !C.isDone(g, C.getLog(st, g.id, date)); if (on) buzz(20); setLog(g.id, date, { v: on ? 1 : null, skip: false }); },
  add: (b) => { const g = goal(b.dataset.id); buzz(20); setLog(g.id, date, { v: C.round((C.getLog(st, g.id, date).v || 0) + g.step), skip: false }, { undo: !sheet }); },
  sub: (b) => { const g = goal(b.dataset.id); setLog(g.id, date, { v: Math.max(0, C.round((C.getLog(st, g.id, date).v || 0) - g.step)), skip: false }); },
  setval: (b) => { const x = $('#dval').value; if (x === '' || (goal(b.dataset.id).type !== 'stage' && Number(x) < 0)) return toast('숫자를 적어 주세요'); setLog(b.dataset.id, date, { v: Number(x), skip: false }); if (goal(b.dataset.id).type !== 'stage') toast('기록했어요'); },
  clear: (b) => setLog(b.dataset.id, date, { v: null }),
  zero: (b) => setLog(b.dataset.id, date, { v: 0, skip: false }),
  skip: (b) => setLog(b.dataset.id, date, { skip: !C.getLog(st, b.dataset.id, date).skip }),
  timer: (b) => {
    const was = local.timer?.gid; if (was) stopTimer();
    if (was !== b.dataset.id) { local.timer = { gid: b.dataset.id, date: today, at: Date.now() }; saveLocal(); render(); toast('타이머를 시작했어요. 앱을 닫아도 시간은 계속 재요'); }
  },
  edit: (b) => { const g = goal(b.dataset.id); openForm(g, g.id); },
  up: (b) => move(goal(b.dataset.id), -1), down: (b) => move(goal(b.dataset.id), 1),
  archive: (b) => { const g = goal(b.dataset.id); closeSheet(); touch(g, { archived: true }); toast('보관했어요. 설정에서 되살릴 수 있어요', () => touch(g, { archived: false })); },
  restore: (b) => touch(goal(b.dataset.id), { archived: false }),
  ftype: (b) => { const d = readForm(); d.type = b.dataset.k; if (d.type === 'stage') d.freq.kind = 'days'; drawForm(); },
  fkind: (b) => { readForm().freq.kind = b.dataset.k; drawForm(); },
  fday: (b) => { const f = readForm().freq, i = Number(b.dataset.i); f.days = f.days.includes(i) ? f.days.filter((x) => x !== i) : [...f.days, i]; drawForm(); },
  fradd: () => { const d = readForm(), t = $('#frem').value; if (!t) return toast('시각을 먼저 골라 주세요'); if (d.reminders.length >= 6) return toast('알람은 6개까지 넣을 수 있어요'); if (!d.reminders.includes(t)) d.reminders.push(t); d.reminders.sort(); drawForm(); },
  frdel: (b) => { const d = readForm(); d.reminders = d.reminders.filter((t) => t !== b.dataset.t); drawForm(); },
  femoji: (b) => { readForm().emoji = b.dataset.e; drawForm(); }, fcolor: (b) => { readForm().color = b.dataset.c; drawForm(); },
  fsave: saveForm,
  fdel: (b) => {
    if (!b.dataset.armed) { b.dataset.armed = 1; b.textContent = '한 번 더 누르면 기록까지 지워져요'; return; }
    const id = sheet.id; st.goals = st.goals.map((g) => (g.id === id ? { id, deleted: true, updatedAt: Date.now() } : g));
    for (const k of Object.keys(st.logs)) if (k.startsWith(id + '|')) delete st.logs[k];
    if (local.timer?.gid === id) local.timer = null;
    closeSheet(); save(); render(); toast('삭제했어요');
  },
  theme: (b) => { local.theme = b.dataset.k; saveLocal(); render(); },
  notif: askNotif,
  testnotif: async () => { (await navigator.serviceWorker.ready).showNotification('🎯 알림이 잘 와요', { body: '이렇게 보여 드릴게요.', icon: 'icons/icon-192.png', badge: 'icons/badge.png', vibrate: [200, 100, 200] }); },
  install: async () => { installEvt.prompt(); await installEvt.userChoice; installEvt = null; render(); },
  connect: () => { const id = $('#cid').value.trim(); if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(id)) return toast('클라이언트 ID는 .apps.googleusercontent.com으로 끝나요'); local.clientId = id; saveLocal(); return sync(); },
  sync: () => sync(),
  disconnect: () => { Drive.forget(); local.connected = false; saveLocal(); render(); toast('연결을 끊었어요. 드라이브의 파일은 그대로 있어요'); },
  share, import: importFile,
  export: () => download(`목표달성서포트_${today}.json`, backup(), 'application/json'),
  csv: () => download(`목표달성서포트_${today}.csv`, C.toCsv(st), 'text/csv'),
  update: async () => { const r = await navigator.serviceWorker?.getRegistration(); if (!r) return toast('이 환경에서는 업데이트를 확인할 수 없어요'); await r.update().catch(() => {}); r.active?.postMessage({ type: 'check' }); toast('확인했어요. 새 버전이 있으면 곧 바뀌어요'); },
  reset: async (b) => { if (!arm(b, '한 번 더 누르면 모두 지워져요')) return; Drive.forget(); st = C.emptyState(); Object.assign(local, { connected: false, timer: null, fired: {}, snooze: [], lastSync: 0 }); await save(); local.dirty = false; await saveLocal(); render(); toast('이 휴대폰의 자료를 모두 지웠어요'); },
  reload: () => location.reload(),
  nset: (b) => Native.call('settings', b.dataset.k),
  nloop: (b) => { Native.call('setLoop', !!b.dataset.k); render(); },
  npin: () => Native.call('pinWidget'),
  aopen: () => { const r = alarms.shift(); drawAlarm(); date = today; const g = goal(r.gid); if (!g) return; if (g.type === 'check') setLog(g.id, today, { v: 1, skip: false }); else openSheet({ kind: 'detail', id: g.id }); },
  asnooze: () => { const r = alarms.shift(); local.snooze.push({ r, at: Date.now() + 6e5 }); saveLocal(); drawAlarm(); },
  aclose: () => { alarms.shift(); drawAlarm(); },
};
document.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) A[b.dataset.act](b); });
document.addEventListener('change', (e) => {
  if (e.target.id !== 'dnote' || sheet?.kind !== 'detail') return;
  // 여기서 화면을 다시 그리면 메모 직후에 누른 버튼이 사라져 눌리지 않는다.
  const key = C.logKey(sheet.id, date);
  st.logs[key] = { v: null, skip: false, ...st.logs[key], note: e.target.value.trim(), t: Date.now() };
  save();
});
$('#sheet').addEventListener('click', (e) => { if (e.target === e.currentTarget && sheet?.kind === 'detail') closeSheet(); });
$('#sheet').addEventListener('close', () => { sheet = null; if (pendingReload) applyUpdate(); });
$('#alarm').addEventListener('close', () => { if (alarms.length && !$('#alarm').open) { alarms.shift(); drawAlarm(); } });
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; if (tab === 'settings') render(); });

// 입력 중에는 새로고침하지 않고, 창을 닫은 뒤 새 버전을 적용한다.
function applyUpdate() {
  if (sheet || alarms.length || syncing || document.activeElement?.id === 'cid') { pendingReload = true; $('#banner').innerHTML = '<span>새 버전이 준비됐어요</span><button data-act="reload">적용</button>'; return; }
  sessionStorage.setItem('updated', '1'); location.reload();
}
function onMessage({ data }) {
  if (data?.type === 'updated') applyUpdate();
  if (data?.type === 'done' && goal(data.gid)) { alarms.splice(0, alarms.length, ...alarms.filter((a) => a.gid !== data.gid)); drawAlarm(); setLog(data.gid, data.date, { v: 1, skip: false }); }
}

// 알림·위젯에서 누른 기록을 가져온다. 저장한 뒤에만 확인 표시를 보내 기록이 빠지지 않게 한다.
let pulling = Promise.resolve();
const pullNative = () => (pulling = pulling.then(async () => {
  const ops = JSON.parse(Native.call('ops'));
  if (ops.length) {
    for (const o of ops) {
      if (!goal(o.gid)) continue;
      const key = C.logKey(o.gid, o.date), old = st.logs[key];
      st.logs[key] = { note: '', ...old, v: o.kind === 'add' ? C.round((old?.v || 0) + o.v) : o.v, skip: false, t: o.t };
    }
    await DB.set('state', st);
    Native.call('ack', ops.length);
    save();
  }
  const text = Native.call('takeImport'), open = Native.call('takeOpen');
  render();
  if (text) await importText(text);
  if (open && goal(open)) { date = today; openSheet({ kind: 'detail', id: open }); }
}));
if (Native.isNative) {
  window.goalNativeEvent = () => { if (started) { tick(); pullNative(); } };
  window.goalNativeBack = () => { if ($('#sheet').open) { closeSheet(); return true; } if (tab !== 'today') { A.tab({ dataset: { k: 'today' } }); return true; } return false; };
}

let started = false;
async function start() {
  try { st = (await DB.get('state')) || st; Object.assign(local, await DB.get('local')); }
  catch { toast('저장소를 열 수 없어 기록이 남지 않아요. 시크릿 모드인지 확인해 주세요.'); }
  const q = new URLSearchParams(location.search);
  if (q.size) history.replaceState(null, '', location.pathname);
  render();
  const id = q.get('done');
  if (id && goal(id)?.type === 'check' && /^\d{4}-\d{2}-\d{2}$/.test(q.get('date'))) setLog(id, q.get('date'), { v: 1, skip: false });
  if (q.get('new')) openForm();
  if (sessionStorage.getItem('updated')) { sessionStorage.removeItem('updated'); toast('새 버전으로 바뀌었어요'); }
  started = true;
  tick(); setInterval(tick, 15000);
  if (Native.isNative) { await pullNative(); Native.push(st); if (local.connected) sync(true); }
  if (local.clientId && !Native.isNative) Drive.loadGis().catch(() => {}); // 누른 직후 팝업을 띄울 수 있게 미리 불러온다.
  navigator.storage?.persist?.();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', onMessage);
    navigator.serviceWorker.register('sw.js', { type: 'module', updateViaCache: 'none' }).then(() => navigator.serviceWorker.ready).then((r) => {
      const check = () => { r.update().catch(() => {}); r.active?.postMessage({ type: 'check' }); };
      check(); setInterval(check, 36e5);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) { tick(); check(); } });
      if (window.Notification?.permission === 'granted') registerPeriodic();
    }).catch(() => {});
  }
}
start();
