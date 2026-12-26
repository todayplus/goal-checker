package io.github.todayplus.goalchecker;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.widget.RemoteViews;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

/** 오늘 할 목표를 보여 주고 바로 체크하는 홈 화면 위젯 */
public class GoalWidget extends AppWidgetProvider {
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) {
            Bundle o = m.getAppWidgetOptions(id);
            int h = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
            m.updateAppWidget(id, views(c, h == 0 ? 3 : Math.max(1, (h - 76) / 52)));
        }
    }
    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { onUpdate(c, m, new int[] {id}); }

    static void refresh(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        new GoalWidget().onUpdate(c, m, m.getAppWidgetIds(new ComponentName(c, GoalWidget.class)));
    }

    static RemoteViews views(Context c, int max) {
        Plan p = Store.plan(c);
        LocalDate today = LocalDate.now();
        int f = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        List<JSONObject> list = new ArrayList<>(), later = new ArrayList<>();
        for (JSONObject g : p.goals()) if (p.due(g, today)) (p.settled(g, today) ? later : list).add(g);
        list.addAll(later); // 남은 목표를 위에
        int[] s = p.score(today);
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
        v.setTextViewText(R.id.score, s[1] == 0 ? "" : s[0] + "/" + s[1]);
        v.setOnClickPendingIntent(R.id.head, PendingIntent.getActivity(c, 3, new Intent(c, MainActivity.class), f));
        v.removeAllViews(R.id.rows);
        for (JSONObject g : list.subList(0, Math.min(max, list.size()))) v.addView(R.id.rows, row(c, p, g, today, f));
        v.setTextViewText(R.id.foot, list.isEmpty() ? "앱에서 오늘 할 목표를 만들어 주세요" : list.size() > max ? "외 " + (list.size() - max) + "개" : "");
        return v;
    }

    private static RemoteViews row(Context c, Plan p, JSONObject g, LocalDate today, int f) {
        String gid = g.optString("id"), type = g.optString("type"), unit = g.optString("unit");
        JSONObject l = p.log(g, today);
        boolean done = p.done(g, today), tap = Store.tappable(g);
        String v = Plan.num(l.optDouble("v", 0)), target = Plan.num(g.optDouble("target", 1)), sub;
        if (l.optBoolean("skip")) sub = "휴식";
        else if (type.equals("check")) sub = done ? "완료" : g.optString("cue");
        else if (type.equals("stage")) sub = done ? "오늘 기록함" : "오늘 값 기록";
        else sub = v + " / " + (type.equals("limit") ? "최대 " : "") + target + unit;
        if (Plan.weekly(g)) sub = (sub.isEmpty() ? "" : sub + " · ") + "이번 주 " + p.weekCount(g, today) + "/" + g.optJSONObject("freq").optInt("times");
        RemoteViews r = new RemoteViews(c.getPackageName(), R.layout.widget_row);
        r.setTextViewText(R.id.emoji, g.optString("emoji"));
        r.setTextViewText(R.id.name, g.optString("name"));
        r.setTextViewText(R.id.sub, sub);
        r.setTextViewText(R.id.btn, type.equals("check") ? "✓" : tap ? "+" + Plan.num(g.optDouble("step", 1)) : "기록");
        r.setContentDescription(R.id.btn, g.optString("name") + (type.equals("check") ? done ? " 완료 취소" : " 완료" : " 기록"));
        boolean on = done && !type.equals("limit");
        r.setInt(R.id.btn, "setBackgroundResource", on ? R.drawable.w_btn_on : R.drawable.w_btn);
        r.setTextColor(R.id.btn, c.getColor(on ? R.color.on : type.equals("check") ? R.color.dim : R.color.ink));
        PendingIntent open = PendingIntent.getActivity(c, Alarms.id(gid), Alarms.about(c, MainActivity.class, "open", gid, today), f);
        r.setOnClickPendingIntent(R.id.row, open);
        r.setOnClickPendingIntent(R.id.btn, tap ? PendingIntent.getBroadcast(c, Alarms.id(gid), Alarms.about(c, AlarmReceiver.class, "widget", gid, today), f) : open);
        return r;
    }
}
