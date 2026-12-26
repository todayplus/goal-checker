// 화면과 무관한 계산 로직. 브라우저·서비스워커·테스트에서 함께 쓴다.
export const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];
const RRULE_DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const pad = (n) => String(n).padStart(2, '0');

export const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const toDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return ymd(d); };
export const dayDiff = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5);
export const weekStart = (s) => addDays(s, -((toDate(s).getDay() + 6) % 7)); // 월요일 시작
export const round = (n) => Math.round(n * 100) / 100;
export const hm = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

export const emptyState = () => ({ schema: 1, goals: [], logs: {} });
export const logKey = (gid, date) => `${gid}|${date}`;
export const getLog = (st, gid, date) => st.logs[logKey(gid, date)] || {};
export const activeGoals = (st) => st.goals.filter((g) => !g.deleted && !g.archived).sort((a, b) => a.order - b.order);

export function isDone(g, log) {
  if (log.v == null) return false;
  if (g.type === 'stage') return true;
  if (g.type === 'limit') return log.v <= g.target;
  return log.v >= (g.type === 'check' ? 1 : g.target);
}
export const inPeriod = (g, date) => date >= g.start && (!g.end || date <= g.end);
export const isDue = (g, date) => inPeriod(g, date) && (g.freq.kind === 'week' || g.freq.days.includes(toDate(date).getDay()));

export function weekCount(st, g, date) {
  const w = weekStart(date);
  let n = 0;
  for (let i = 0; i < 7; i++) if (isDone(g, getLog(st, g.id, addDays(w, i)))) n++;
  return n;
}

// 하루 달성률. 주 n회 목표는 한 날에만 더해서 쉬는 날이 미달로 보이지 않게 한다.
export function dayScore(st, date) {
  let due = 0, done = 0;
  for (const g of activeGoals(st)) {
    if (g.type === 'stage' || !isDue(g, date)) continue;
    const log = getLog(st, g.id, date);
    if (log.skip) continue;
    const ok = isDone(g, log);
    if (g.freq.kind === 'week' && !ok) continue;
    due++; if (ok) done++;
  }
  return { due, done, rate: due ? done / due : null };
}

// 연속 기록. 휴식한 날은 끊지도 더하지도 않고, 오늘은 아직 안 했어도 끊지 않는다.
export function streak(st, g, today = ymd()) {
  let run = 0, best = 0;
  if (g.freq.kind === 'week') {
    const last = weekStart(today);
    for (let w = weekStart(g.start); w <= last; w = addDays(w, 7)) {
      if (weekCount(st, g, w) >= g.freq.times) best = Math.max(best, ++run);
      else if (w !== last) {
        let skipped = false;
        for (let i = 0; i < 7; i++) if (getLog(st, g.id, addDays(w, i)).skip) skipped = true;
        if (!skipped) run = 0;
      }
    }
    return { now: run, best, unit: '주' };
  }
  for (let d = g.start; d <= today; d = addDays(d, 1)) {
    if (!isDue(g, d)) continue;
    const log = getLog(st, g.id, d);
    if (log.skip) continue;
    if (isDone(g, log)) best = Math.max(best, ++run);
    else if (d !== today) run = 0;
  }
  return { now: run, best, unit: '일' };
}

export function rate(st, g, days = 30, today = ymd()) {
  let due = 0, done = 0;
  if (g.freq.kind === 'week') {
    const last = weekStart(today);
    const from = [weekStart(g.start), addDays(last, -21)].sort()[1];
    for (let w = from; w <= last; w = addDays(w, 7)) {
      const n = Math.min(weekCount(st, g, w), g.freq.times);
      if (w === last && n < g.freq.times) continue;
      due += g.freq.times; done += n;
    }
  } else {
    for (let i = 0; i < days; i++) {
      const d = addDays(today, -i);
      if (!isDue(g, d)) continue;
      const log = getLog(st, g.id, d);
      const ok = isDone(g, log);
      if (log.skip || (d === today && !ok)) continue;
      due++; if (ok) done++;
    }
  }
  return due ? done / due : null;
}

export const measurements = (st, g) => Object.entries(st.logs)
  .filter(([k, l]) => k.startsWith(g.id + '|') && l.v != null)
  .map(([k, l]) => ({ date: k.split('|')[1], v: l.v }))
  .sort((a, b) => (a.date < b.date ? -1 : 1));

export function stagePoints(from, to, size) {
  const dir = to < from ? -1 : 1, out = [];
  for (let i = 1; i <= 100; i++) {
    const p = round(from + dir * size * i);
    if ((to - p) * dir <= 0) break;
    out.push(p);
  }
  return [...out, to];
}

// 큰 목표: 시작값에서 최종값까지를 작은 단계로 나눠 현재 위치를 계산한다.
export function stageInfo(st, g, today = ymd()) {
  const ms = measurements(st, g);
  const cur = ms.length ? ms[ms.length - 1].v : g.from;
  const dir = g.to < g.from ? -1 : 1;
  const points = stagePoints(g.from, g.to, g.size);
  const passed = points.filter((p) => (cur - p) * dir >= 0).length;
  const progress = Math.max(0, Math.min(1, (cur - g.from) / (g.to - g.from)));
  let eta = null;
  if (ms.length > 1 && passed < points.length) {
    const a = ms[0], b = ms[ms.length - 1], span = dayDiff(a.date, b.date);
    const perDay = span >= 7 ? ((b.v - a.v) * dir) / span : 0;
    const left = perDay > 0 ? Math.ceil(((g.to - b.v) * dir) / perDay) : Infinity;
    if (left <= 3650) eta = addDays(b.date, left);
  }
  const daysLeft = g.end ? dayDiff(today, g.end) : null;
  const left = round(Math.max(0, (g.to - cur) * dir));
  return { ms, cur, dir, points, passed, progress, eta, daysLeft, left, next: points[passed] ?? null, done: passed === points.length,
    perWeek: daysLeft > 0 && left ? round(left / (daysLeft / 7)) : null };
}

// 오늘 울려야 할 알람 목록
export function remindersFor(st, date) {
  const out = [];
  for (const g of activeGoals(st)) {
    if (!isDue(g, date)) continue;
    const log = getLog(st, g.id, date);
    // 상한 목표는 기록만 있어도 확인한 것으로 본다.
    const settled = log.skip || (g.type === 'limit' ? log.v != null : isDone(g, log));
    if (settled || (g.freq.kind === 'week' && weekCount(st, g, date) >= g.freq.times)) continue;
    for (const time of g.reminders || []) out.push({ id: `${g.id}|${date}|${time}`, gid: g.id, name: g.name, emoji: g.emoji, cue: g.cue, time });
  }
  return out.sort((a, b) => (a.time < b.time ? -1 : 1));
}

export function calendarUrl(g, time, appUrl, today = ymd(), tz = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const days = g.freq.kind === 'week' ? [0, 1, 2, 3, 4, 5, 6] : g.freq.days;
  let first = g.start > today ? g.start : today;
  while (!days.includes(toDate(first).getDay())) first = addDays(first, 1);
  const [h, m] = time.split(':').map(Number);
  const s = toDate(first); s.setHours(h, m);
  const e = new Date(s.getTime() + 15 * 6e4);
  const f = (d) => `${ymd(d).replaceAll('-', '')}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  let rule = days.length === 7 ? 'RRULE:FREQ=DAILY' : `RRULE:FREQ=WEEKLY;BYDAY=${days.map((d) => RRULE_DAYS[d]).join(',')}`;
  if (g.end) {
    const u = toDate(g.end); u.setHours(23, 59, 59);
    rule += `;UNTIL=${u.toISOString().replace(/[-:]|\.\d+/g, '')}`;
  }
  const q = new URLSearchParams({ action: 'TEMPLATE', text: `${g.emoji} ${g.name}`, dates: `${f(s)}/${f(e)}`, ctz: tz, recur: rule, details: `${g.cue ? g.cue + '\n' : ''}${appUrl}` });
  return `https://calendar.google.com/calendar/render?${q}`;
}

// 두 기기의 자료를 항목별 최신 시각 기준으로 합친다. 삭제 표시도 함께 전파된다.
export function merge(a, b) {
  const goals = new Map();
  for (const g of [...a.goals, ...b.goals]) {
    const old = goals.get(g.id);
    if (!old || g.updatedAt > old.updatedAt) goals.set(g.id, g);
  }
  const logs = { ...a.logs };
  for (const [k, l] of Object.entries(b.logs)) if (!logs[k] || l.t > logs[k].t) logs[k] = l;
  for (const k of Object.keys(logs)) if (goals.get(k.split('|')[0])?.deleted) delete logs[k];
  return { schema: 1, goals: [...goals.values()], logs };
}

const TYPES = ['check', 'amount', 'time', 'limit', 'stage'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const num = (v) => typeof v === 'number' && Number.isFinite(v);

// 백업 파일·드라이브 파일을 읽을 때 형식을 확인하고 아는 필드만 남긴다.
export function clean(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.goals) || !raw.logs || typeof raw.logs !== 'object') throw new Error('이 앱의 백업 파일이 아닙니다.');
  if (raw.schema > 1) throw new Error('더 새로운 버전에서 만든 백업입니다. 앱을 먼저 업데이트해 주세요.');
  const text = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  const goals = [];
  for (const g of raw.goals) {
    if (!g || !/^[\w-]{1,60}$/.test(g.id) || !num(g.updatedAt)) continue;
    if (g.deleted) { goals.push({ id: g.id, deleted: true, updatedAt: g.updatedAt }); continue; }
    if (!TYPES.includes(g.type) || !DATE.test(g.start)) continue;
    if (g.type === 'stage' && !(num(g.from) && num(g.to) && num(g.size) && g.size > 0 && g.from !== g.to)) continue;
    if (['amount', 'time', 'limit'].includes(g.type) && !num(g.target)) continue;
    const days = Array.isArray(g.freq?.days) ? g.freq.days.filter((d) => Number.isInteger(d) && d >= 0 && d < 7) : [];
    goals.push({
      id: g.id, name: text(g.name, 60) || '이름 없는 목표', emoji: text(g.emoji, 16) || '🎯', color: /^#[0-9a-f]{6}$/i.test(g.color) ? g.color : '#c2410c',
      type: g.type, unit: text(g.unit, 10), target: num(g.target) ? g.target : 1, step: num(g.step) && g.step > 0 ? g.step : 1,
      from: num(g.from) ? g.from : null, to: num(g.to) ? g.to : null, size: num(g.size) ? g.size : null,
      freq: g.freq?.kind === 'week' ? { kind: 'week', times: Math.min(7, Math.max(1, Math.round(g.freq.times) || 1)) } : { kind: 'days', days: days.length ? days : [0, 1, 2, 3, 4, 5, 6] },
      reminders: (Array.isArray(g.reminders) ? g.reminders : []).filter((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)).slice(0, 6),
      cue: text(g.cue, 100), start: g.start, end: DATE.test(g.end) ? g.end : null, archived: !!g.archived, order: num(g.order) ? g.order : 0, updatedAt: g.updatedAt,
    });
  }
  const logs = {};
  for (const [k, l] of Object.entries(raw.logs)) {
    if (!/^[\w-]{1,60}\|\d{4}-\d{2}-\d{2}$/.test(k) || !l || !num(l.t)) continue;
    logs[k] = { v: num(l.v) ? l.v : null, skip: !!l.skip, note: text(l.note, 500), t: l.t };
  }
  return { schema: 1, goals, logs };
}

export function toCsv(st) {
  const q = (s) => { const t = String(s ?? ''); return `"${(/^[=+\-@]/.test(t) && Number.isNaN(Number(t)) ? "'" + t : t).replaceAll('"', '""')}"`; };
  const rows = [['날짜', '목표', '기록', '단위', '달성', '휴식', '메모']];
  const byId = Object.fromEntries(st.goals.map((g) => [g.id, g]));
  for (const [k, l] of Object.entries(st.logs).sort((a, b) => (a[0].split('|')[1] < b[0].split('|')[1] ? -1 : 1))) {
    const [gid, date] = k.split('|'), g = byId[gid];
    if (!g || g.deleted || (l.v == null && !l.skip && !l.note)) continue;
    rows.push([date, g.name, l.v ?? '', g.unit, g.type === 'stage' ? '' : isDone(g, l) ? 'O' : '', l.skip ? 'O' : '', l.note]);
  }
  return '\ufeff' + rows.map((r) => r.map(q).join(',')).join('\r\n');
}
