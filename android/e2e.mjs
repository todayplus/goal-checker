// 에뮬레이터에서 알람·위젯·기록 연결을 실제로 눌러 본다. 사용: node android/e2e.mjs app-debug.apk
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';

const PKG = 'io.github.todayplus.goalchecker', ROOT = new URL('..', import.meta.url).pathname;
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 5e7 });
const sh = (c) => adb('shell', c);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const ok = (c, m) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) failed++; };
mkdirSync('screens', { recursive: true });
const shot = (n) => writeFileSync(`screens/${n}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 5e7 }));
async function until(f, ms = 20000) { const end = Date.now() + ms; for (;;) { let r; try { r = await f(); } catch { r = null; } if (r) return r; if (Date.now() > end) return null; await sleep(500); } }

const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = createServer((q, r) => {
  const p = new URL(q.url, 'http://x').pathname.replace('/goal-checker/', '') || 'index.html';
  try { const b = readFileSync(join(ROOT, p)); r.writeHead(200, { 'content-type': MIME[extname(p)] || 'text/plain' }); r.end(b); } catch { r.writeHead(404); r.end(); }
}).listen(8123);

// 웹뷰 안에서 코드를 실행한다.
async function js(code) {
  const pid = sh(`pidof ${PKG}`).trim();
  adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${pid}`);
  const page = (await (await fetch('http://localhost:9333/json')).json()).find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((y, n) => { ws.onopen = y; ws.onerror = n; });
  const res = await new Promise((y) => { ws.onmessage = (m) => y(JSON.parse(m.data)); ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true } })); });
  ws.close();
  if (res.result.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails));
  return res.result.result.value;
}
const state = () => js("const D=await import('./store.js');const s=await D.get('state');return s");
const launch = () => sh(`am start -W -n ${PKG}/.MainActivity`);
const ready = () => until(() => js("return !!document.querySelector('#tabs button')"));
function tapText(re) {
  sh('uiautomator dump /sdcard/u.xml'); const x = sh('cat /sdcard/u.xml');
  for (const n of x.match(/<node [^>]*>/g) || []) {
    const t = (n.match(/ text="([^"]*)"/)?.[1] || '') + '|' + (n.match(/content-desc="([^"]*)"/)?.[1] || '');
    if (!re.test(t)) continue;
    const [a, b, c, d] = n.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/).slice(1).map(Number);
    sh(`input tap ${(a + c) >> 1} ${(b + d) >> 1}`); return true;
  }
  return false;
}
const plus = (min) => sh(`date -d @$(( $(date +%s) + ${min * 60} )) +%H:%M`).trim();
const notes = () => sh('dumpsys notification --noredact');
const make = (tpl, time) => js(`const c=(s)=>document.querySelector(s).click();const w=()=>new Promise(r=>setTimeout(r,300));c('#fab');await w();c('#sheet [data-act=tpl][data-i="${tpl}"]');await w();${time ? `document.querySelector('#frem').value='${time}';` : "document.querySelectorAll('[data-act=frdel]').forEach(b=>b.click());"}await w();c('[data-act=fsave]');await w();return document.querySelector('#sheet').open`);

try {
  adb('root'); await sleep(3000); adb('wait-for-device');
  adb('install', '-r', process.argv[2]);
  adb('reverse', 'tcp:8123', 'tcp:8123');
  sh(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`);
  launch();
  ok(await ready(), '앱 화면 열림'); await sleep(1500); shot('1-empty');
  const info = await js('return JSON.parse(GoalNative.info())');
  ok(info.exact && info.notif, `권한 ${JSON.stringify(info)}`);

  const sec = Number(sh('date +%S')); if (sec > 40) await sleep((62 - sec) * 1000);
  const past = plus(-5), when = plus(2);
  await make(1, past); // 이미 지난 시각의 목표는 바로 울리면 안 된다.
  await make(0, null);
  await make(6, when); // 양식에 08:00이 들어 있고 시각을 하나 더한다.
  await js(`document.querySelector('[data-act=tab][data-k=today]').click()`); await sleep(1500); shot('2-goals');
  ok(!notes().includes(`${PKG}|`) && !/걷기/.test(notes()), '지난 시각은 울리지 않음');
  ok(sh(`dumpsys alarm`).includes(PKG), '시스템 알람 예약됨');

  sh('input keyevent HOME'); await sleep(1500);
  sh(`kill -9 $(pidof ${PKG})`); await sleep(1500); // force-stop과 달리 시스템이 앱을 정리한 상황과 같다.
  let alive = true; try { alive = !!sh(`pidof ${PKG}`).trim(); } catch { alive = false; }
  ok(!alive, '앱이 완전히 닫힘');
  sh('input keyevent SLEEP');
  ok(await until(() => /영양제 먹기/.test(notes()), 150000), `닫힌 상태에서 ${when} 알람 울림`);
  await sleep(2500); shot('3-alarm-locked');
  ok(sh('dumpsys activity activities').includes('AlarmActivity'), '잠금 화면에 알람 화면');
  ok(await until(() => tapText(/^10분 뒤 다시/), 10000), '10분 뒤 누름'); await sleep(1500);
  ok(/snooze/.test(sh(`run-as ${PKG} cat shared_prefs/goal.xml`)) && sh(`run-as ${PKG} cat shared_prefs/goal.xml`).includes('&quot;at&quot;'), '다시 알림 저장됨');

  sh('input keyevent WAKEUP'); sh('wm dismiss-keyguard'); await sleep(1000);
  sh(`am start -W -n ${PKG}/.WidgetPreview`); await sleep(1500); shot('4-widget');
  ok(tapText(/\+1\|/), '위젯 +1'); await sleep(1000);
  ok(tapText(/영양제 먹기 완료/), '위젯 체크'); await sleep(1000);
  sh('input keyevent BACK'); sh(`am start -W -n ${PKG}/.WidgetPreview`); await sleep(1500); shot('5-widget-done');
  sh('input keyevent BACK'); launch(); await ready(); await sleep(2000);
  const st = await state(), today = sh('date +%F').trim();
  const v = (name) => st.logs[`${st.goals.find((g) => g.name === name).id}|${today}`]?.v;
  ok(v('물 마시기') === 1 && v('영양제 먹기') === 1, `위젯 기록이 앱에 반영 (물 ${v('물 마시기')}, 영양제 ${v('영양제 먹기')})`);
  await js("dispatchEvent(new Event('x'));window.goalNativeEvent('resume')"); await sleep(800);
  const st2 = await state(); ok(st2.logs[`${st2.goals.find((g) => g.name === '물 마시기').id}|${today}`].v === 1, '두 번 더해지지 않음');
  shot('6-app-after');

  await js("document.querySelector('[data-k=settings]').click()"); await sleep(600); shot('7-settings');
  sh('input keyevent BACK'); await sleep(600);
  ok(await js("return document.querySelector('[data-k=today]').getAttribute('aria-current')==='page'"), '뒤로 가기로 오늘 화면');
  await js("GoalNative.share('t.txt','x','text/plain')"); await sleep(2000); shot('8-share');
  ok(/chooser|Resolver/i.test(sh('dumpsys activity activities')), '공유 창'); sh('input keyevent BACK'); await sleep(500);

  // 크롬에서 공유한 백업을 받는다.
  const backup = JSON.stringify({ schema: 1, goals: [{ id: 'imp', name: 'imported', emoji: 'x', color: '#1d5fc4', type: 'check', target: 1, step: 1, freq: { kind: 'days', days: [0, 1, 2, 3, 4, 5, 6] }, reminders: [], start: today, end: null, order: 9, updatedAt: 1 }], logs: {} });
  sh(`am start -W -a android.intent.action.SEND -t text/plain -n ${PKG}/.MainActivity --es android.intent.extra.TEXT '${backup}'`); await sleep(2000);
  ok((await state()).goals.some((g) => g.name === 'imported'), '백업 가져오기');

  console.log('INFO', JSON.stringify(await js("const r=await navigator.serviceWorker?.getRegistration();const c=await caches.open('goal-support-shell');return {ua:navigator.userAgent,ctl:!!navigator.serviceWorker?.controller,act:r?.active?.state,inst:r?.installing?.state,n:(await c.keys()).length}")));

  // 인터넷이 끊긴 상태로 다시 연다.
  sh('input keyevent HOME'); sh(`am force-stop ${PKG}`); server.closeAllConnections(); server.close(); adb('reverse', '--remove-all'); launch();
  const up = await ready(); await sleep(1000); shot('9-offline');
  console.log('INFO', sh('logcat -d -s goal:W').trim().split('\n').slice(-4).join(' | '));
  ok(up, '오프라인에서 열림');
  const kept = (await state().catch((e) => ({ goals: [String(e)] }))).goals; ok(kept.length === 4, `기록 유지 ${kept.length} ${up ? '' : JSON.stringify(kept)}`);

  // 다시 켠 뒤 예약 복구
  sh('input keyevent HOME'); await sleep(500); sh(`kill -9 $(pidof ${PKG})`);
  sh(`am broadcast -a android.intent.action.BOOT_COMPLETED -n ${PKG}/.SystemReceiver`); await sleep(1500);
  ok(sh('dumpsys alarm').includes(PKG), '재부팅 뒤 알람 유지');
} catch (e) { console.log('ERROR', e); failed++; try { shot('error'); } catch { /* 기기가 꺼짐 */ } console.log(sh('logcat -d -t 200 AndroidRuntime:E chromium:I *:S')); }
console.log(failed ? `실패 ${failed}건` : '모두 통과');
process.exit(failed ? 1 : 0);
