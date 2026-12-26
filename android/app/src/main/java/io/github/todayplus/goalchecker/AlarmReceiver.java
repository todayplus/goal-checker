package io.github.todayplus.goalchecker;

import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.service.notification.StatusBarNotification;
import java.time.LocalDate;
import org.json.JSONObject;

/** 예약한 알람과 알림·위젯의 버튼을 처리한다. 앱이 꺼져 있어도 시스템이 깨워 준다. */
public class AlarmReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        String gid = i.getStringExtra("gid"), date = i.getStringExtra("date");
        switch (String.valueOf(i.getAction())) {
            case "fire": Alarms.ringDue(c); break;
            case "tap": Alarms.dismiss(c, gid); Store.tap(c, gid, LocalDate.parse(date), false); break;
            case "widget": Alarms.dismiss(c, gid); Store.tap(c, gid, LocalDate.now(), true); break;
            case "snooze": Alarms.dismiss(c, gid); Alarms.snooze(c, gid, date); break;
            case "hush":
                JSONObject g = Store.plan(c).goal(gid);
                for (StatusBarNotification n : c.getSystemService(NotificationManager.class).getActiveNotifications())
                    if (g != null && n.getId() == Alarms.id(gid)) Alarms.show(c, g, LocalDate.parse(date), true);
                break;
            default:
        }
    }
}
