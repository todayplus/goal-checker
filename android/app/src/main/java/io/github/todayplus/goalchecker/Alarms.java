package io.github.todayplus.goalchecker;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** 다음에 울릴 알람 하나만 시스템에 예약하고, 울릴 때마다 그다음을 다시 예약한다. */
final class Alarms {
    private Alarms() {}
    static final String CHANNEL = "alarm";
    static final long SNOOZE = 10 * 60_000L, RING = 60_000L, LATE = 60 * 60_000L;

    static long millis(LocalDateTime t) { return t.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli(); }
    static LocalDateTime local(long ms) { return LocalDateTime.ofInstant(Instant.ofEpochMilli(ms), ZoneId.systemDefault()); }

    static PendingIntent fire(Context c) {
        return PendingIntent.getBroadcast(c, 1, new Intent(c, AlarmReceiver.class).setAction("fire"), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static JSONArray snoozes(Context c) {
        try { return new JSONArray(Store.prefs(c).getString("snooze", "[]")); } catch (JSONException e) { return new JSONArray(); }
    }

    static synchronized void schedule(Context c) {
        // 마지막으로 울린 시각 뒤부터 찾으므로, 전원이 꺼져 지나친 알람도 1시간 안이면 바로 울린다.
        long now = System.currentTimeMillis(), last = Store.prefs(c).getLong("last", 0);
        long from = last == 0 || last > now ? now : Math.max(last, now - LATE);
        if (last == 0 || last > now) Store.prefs(c).edit().putLong("last", now).commit();
        LocalDateTime n = Store.plan(c).next(local(from));
        long at = n == null ? Long.MAX_VALUE : millis(n);
        JSONArray s = snoozes(c);
        for (int i = 0; i < s.length(); i++) at = Math.min(at, s.optJSONObject(i).optLong("at"));
        AlarmManager am = c.getSystemService(AlarmManager.class);
        am.cancel(fire(c));
        if (at == Long.MAX_VALUE) return;
        PendingIntent show = PendingIntent.getActivity(c, 2, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        try { am.setAlarmClock(new AlarmManager.AlarmClockInfo(Math.max(at, now + 500), show), fire(c)); }
        catch (SecurityException e) { am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, fire(c)); } // 정확한 알람을 꺼 둔 기기
    }

    static synchronized void ringDue(Context c) {
        long now = System.currentTimeMillis();
        Plan p = Store.plan(c);
        LocalDateTime t = local(Math.max(Store.prefs(c).getLong("last", now), now - LATE)), end = local(now);
        while ((t = p.next(t)) != null && !t.isAfter(end)) for (JSONObject g : p.at(t)) show(c, g, t.toLocalDate(), false);
        JSONArray s = snoozes(c), rest = new JSONArray();
        for (int i = 0; i < s.length(); i++) {
            JSONObject o = s.optJSONObject(i);
            if (o.optLong("at") > now) { rest.put(o); continue; }
            JSONObject g = p.goal(o.optString("gid"));
            LocalDate d = LocalDate.parse(o.optString("date"));
            if (g != null && !p.settled(g, d)) show(c, g, d, false);
        }
        Store.prefs(c).edit().putLong("last", now).putString("snooze", rest.toString()).commit();
        schedule(c);
    }

    static synchronized void snooze(Context c, String gid, String date) {
        try {
            JSONArray s = snoozes(c).put(new JSONObject().put("gid", gid).put("date", date).put("at", System.currentTimeMillis() + SNOOZE));
            Store.prefs(c).edit().putString("snooze", s.toString()).commit();
        } catch (JSONException e) { throw new IllegalStateException(e); }
        schedule(c);
    }

    static Intent about(Context c, Class<?> to, String action, String gid, LocalDate date) {
        return new Intent(c, to).setAction(action).putExtra("gid", gid).putExtra("date", date.toString());
    }
    static int id(String gid) { return gid.hashCode() | 1; }

    /** quiet는 1분 동안 울린 알람을 소리 없이 남겨 둘 때 쓴다. */
    static void show(Context c, JSONObject g, LocalDate date, boolean quiet) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel ch = new NotificationChannel(CHANNEL, "목표 알람", NotificationManager.IMPORTANCE_HIGH);
        ch.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
        ch.enableVibration(true);
        ch.setVibrationPattern(new long[] {0, 400, 200, 400});
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(ch);
        String gid = g.optString("id"), cue = g.optString("cue");
        int id = id(gid), f = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        Notification.Builder b = new Notification.Builder(c, CHANNEL).setSmallIcon(R.drawable.badge).setColor(c.getColor(R.color.key))
            .setContentTitle(g.optString("emoji") + " " + g.optString("name")).setContentText(cue.isEmpty() ? "목표를 실천할 시간이에요." : cue)
            .setCategory(Notification.CATEGORY_ALARM).setVisibility(Notification.VISIBILITY_PUBLIC).setAutoCancel(true).setOnlyAlertOnce(quiet)
            .setContentIntent(PendingIntent.getActivity(c, id, about(c, MainActivity.class, "open", gid, date), f));
        if (Store.tappable(g)) b.addAction(new Notification.Action.Builder(null, label(g), PendingIntent.getBroadcast(c, id, about(c, AlarmReceiver.class, "tap", gid, date), f)).build());
        b.addAction(new Notification.Action.Builder(null, "10분 뒤", PendingIntent.getBroadcast(c, id, about(c, AlarmReceiver.class, "snooze", gid, date), f)).build());
        if (!quiet) b.setFullScreenIntent(PendingIntent.getActivity(c, id, about(c, AlarmActivity.class, "ring", gid, date), f), true);
        Notification n = b.build();
        boolean loop = !quiet && Store.prefs(c).getBoolean("loop", true);
        if (loop) {
            n.flags |= Notification.FLAG_INSISTENT;
            PendingIntent hush = PendingIntent.getBroadcast(c, id, about(c, AlarmReceiver.class, "hush", gid, date), f);
            c.getSystemService(AlarmManager.class).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + RING, hush);
        }
        nm.notify(id, n);
    }

    static String label(JSONObject g) { return "check".equals(g.optString("type")) ? "완료" : "+" + Plan.num(g.optDouble("step", 1)) + g.optString("unit"); }

    static void dismiss(Context c, String gid) {
        c.getSystemService(NotificationManager.class).cancel(id(gid));
        AlarmActivity.closeFor(gid);
    }
}
