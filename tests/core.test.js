import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../core.js';

const daily = { kind: 'days', days: [0, 1, 2, 3, 4, 5, 6] };
const mk = (p = {}) => ({ id: 'a', name: '물', emoji: '💧', color: '#1d5fc4', type: 'check', unit: '', target: 1, step: 1, from: null, to: null, size: null, freq: daily, reminders: [], cue: '', start: '2026-12-01', end: null, archived: false, order: 1, updatedAt: 1, ...p });
const state = (g, days) => ({ schema: 1, goals: [g], logs: Object.fromEntries(Object.entries(days).map(([d, l]) => [`${g.id}|${d}`, { v: null, skip: false, note: '', t: 1, ...(typeof l === 'number' ? { v: l } : l) }])) });

test('목표량·상한 달성 판정', () => {
  assert.equal(C.isDone(mk({ type: 'amount', target: 8 }), { v: 7 }), false);
  assert.equal(C.isDone(mk({ type: 'amount', target: 8 }), { v: 8 }), true);
  assert.equal(C.isDone(mk({ type: 'limit', target: 2 }), { v: 0 }), true);
  assert.equal(C.isDone(mk({ type: 'limit', target: 2 }), { v: 3 }), false);
  assert.equal(C.isDone(mk({ type: 'limit', target: 2 }), {}), false);
});
test('연속 기록: 휴식은 끊지 않고, 오늘 미완료도 끊지 않는다', () => {
  const g = mk();
  const st = state(g, { '2026-12-01': 1, '2026-12-03': 1, '2026-12-04': { skip: true }, '2026-12-05': 1 });
  assert.deepEqual(C.streak(st, g, '2026-12-06'), { now: 2, best: 2, unit: '일' });
  assert.equal(C.streak(st, g, '2026-12-07').now, 0);
});
test('주 n회 목표의 연속 기록은 주 단위', () => {
  const g = mk({ freq: { kind: 'week', times: 2 }, start: '2026-12-07' });
  const st = state(g, { '2026-12-07': 1, '2026-12-09': 1, '2026-12-14': 1, '2026-12-20': 1 });
  assert.deepEqual(C.streak(st, g, '2026-12-22'), { now: 2, best: 2, unit: '주' });
  assert.equal(C.rate(st, g, 30, '2026-12-22'), 1);
});
test('단계 목표: 152kg에서 98kg까지', () => {
  const g = mk({ type: 'stage', from: 152, to: 98, size: 5, unit: 'kg', end: '2026-12-31' });
  assert.equal(C.stagePoints(152, 98, 5).length, 11);
  assert.deepEqual(C.stagePoints(0, 0.3, 0.1), [0.1, 0.2, 0.3]);
  const i = C.stageInfo(state(g, { '2026-12-01': 152, '2026-12-15': 145 }), g, '2026-12-17');
  assert.equal(i.passed, 1); assert.equal(i.next, 142); assert.equal(i.left, 47); assert.equal(i.daysLeft, 14); assert.equal(i.perWeek, 23.5);
  assert.equal(i.eta, C.addDays('2026-12-15', 94));
});
test('알람은 끝낸 목표와 휴식한 날을 건너뛴다', () => {
  const g = mk({ reminders: ['20:00', '08:00'] });
  assert.deepEqual(C.remindersFor(state(g, {}), '2026-12-05').map((r) => r.time), ['08:00', '20:00']);
  assert.equal(C.remindersFor(state(g, { '2026-12-05': 1 }), '2026-12-05').length, 0);
  assert.equal(C.remindersFor(state(g, { '2026-12-05': { skip: true } }), '2026-12-05').length, 0);
});
test('캘린더 링크: 첫 날짜가 고른 요일에 맞는다', () => {
  const g = mk({ freq: { kind: 'days', days: [1, 3] } });
  const q = new URL(C.calendarUrl(g, '07:30', 'https://x.test/', '2026-12-26', 'Asia/Seoul')).searchParams;
  assert.equal(q.get('dates'), '20261228T073000/20261228T074500');
  assert.equal(q.get('recur'), 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE');
  assert.equal(q.get('ctz'), 'Asia/Seoul');
});
test('합치기: 항목별로 최신이 남고 삭제가 전파된다', () => {
  const a = state(mk({ name: '새 이름', updatedAt: 5 }), { '2026-12-01': { v: 1, t: 1 }, '2026-12-02': { v: 3, t: 9 } });
  const b = state(mk({ updatedAt: 2 }), { '2026-12-01': { v: 2, t: 4 }, '2026-12-03': { v: 1, t: 1 } });
  const m = C.merge(a, b);
  assert.equal(m.goals[0].name, '새 이름');
  assert.deepEqual(['01', '02', '03'].map((d) => m.logs[`a|2026-12-${d}`].v), [2, 3, 1]);
  const del = C.merge(m, { schema: 1, goals: [{ id: 'a', deleted: true, updatedAt: 9 }], logs: {} });
  assert.equal(del.goals[0].deleted, true); assert.deepEqual(del.logs, {});
});
test('백업 읽기: 잘못된 값은 버린다', () => {
  assert.throws(() => C.clean({ a: 1 }));
  assert.throws(() => C.clean({ schema: 2, goals: [], logs: {} }));
  const s = C.clean({ goals: [mk(), { id: '"><img>', updatedAt: 1 }, mk({ id: 'b', color: 'red;x', reminders: ['25:00', '09:00'] })], logs: { 'a|2026-12-01': { v: 1, t: 1 }, bad: { t: 1 } } });
  assert.equal(s.goals.length, 2); assert.equal(s.goals[1].color, '#c2410c'); assert.deepEqual(s.goals[1].reminders, ['09:00']); assert.equal(Object.keys(s.logs).length, 1);
  assert.deepEqual(C.clean(JSON.parse(JSON.stringify(s))), s);
});
test('CSV: 수식으로 읽힐 값은 막고 숫자는 그대로 둔다', () => {
  const g = mk({ type: 'stage', from: 0, to: -10, size: 1 });
  const csv = C.toCsv(state(g, { '2026-12-01': { v: -3, note: '=1+1' } }));
  assert.match(csv, /"-3"/); assert.match(csv, /"'=1\+1"/);
});
