// 안드로이드 설치 앱(android/ 폴더)과 주고받는 부분. 웹에서 열면 N이 없어 아무 일도 하지 않는다.
import { activeGoals, weekStart, ymd } from './core.js';
const N = window.GoalNative;
export const isNative = !!N;
export const info = () => JSON.parse(N.info());
export const call = (name, ...a) => N[name](...a);

// 알람과 위젯에 필요한 만큼만 넘긴다: 진행 중인 목표와 이번 주 기록.
export function push(st) {
  if (!N) return;
  const from = weekStart(ymd()), logs = {};
  for (const [k, l] of Object.entries(st.logs)) if (k.split('|')[1] >= from) logs[k] = { v: l.v, skip: l.skip };
  const goals = activeGoals(st).map(({ id, name, emoji, type, unit, target, step, freq, start, end, reminders, cue }) => ({ id, name, emoji, type, unit, target, step, freq, start, end, reminders, cue }));
  N.sync(JSON.stringify({ goals, logs }));
}

let waiting;
window.goalNativeToken = (token, error) => { const w = waiting; waiting = null; if (w) token ? w.ok(token) : w.no(new Error(error || '드라이브 권한을 받지 못했습니다.')); };
export const authorize = () => new Promise((ok, no) => { waiting?.no(new Error('로그인을 다시 시작했습니다.')); waiting = { ok, no }; N.authorize(); });
