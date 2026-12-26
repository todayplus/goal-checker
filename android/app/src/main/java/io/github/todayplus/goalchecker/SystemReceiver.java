package io.github.todayplus.goalchecker;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** 다시 켜기, 앱 업데이트, 시각·시간대 변경 뒤에는 예약이 사라지거나 틀어지므로 다시 건다. */
public class SystemReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        Alarms.schedule(c);
        GoalWidget.refresh(c);
    }
}
