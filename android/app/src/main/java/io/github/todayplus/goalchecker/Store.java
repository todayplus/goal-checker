package io.github.todayplus.goalchecker;

import android.content.Context;
import android.content.SharedPreferences;
import java.time.LocalDate;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** 웹 화면이 넘긴 목표 사본과, 알림·위젯에서 누른 뒤 아직 웹에 반영되지 않은 기록을 보관한다. */
final class Store {
    private Store() {}

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("goal", Context.MODE_PRIVATE); }

    static synchronized Plan plan(Context c) {
        Plan p = new Plan(prefs(c).getString("state", "{}"));
        JSONArray ops = ops(c);
        for (int i = 0; i < ops.length(); i++) p.apply(ops.optJSONObject(i));
        return p;
    }

    static synchronized void setState(Context c, String json) { prefs(c).edit().putString("state", json).commit(); }

    static synchronized JSONArray ops(Context c) {
        try { return new JSONArray(prefs(c).getString("ops", "[]")); } catch (JSONException e) { return new JSONArray(); }
    }

    static synchronized void ack(Context c, int n) {
        JSONArray a = ops(c), rest = new JSONArray();
        for (int i = n; i < a.length(); i++) rest.put(a.opt(i));
        prefs(c).edit().putString("ops", rest.toString()).commit();
    }

    /** 체크 목표는 완료로, 목표량은 한 번 분량을 더한다. toggle이면 이미 한 체크를 취소한다. */
    static synchronized void tap(Context c, String gid, LocalDate date, boolean toggle) {
        Plan p = plan(c);
        JSONObject g = p.goal(gid);
        if (g == null) return;
        try {
            JSONObject op = new JSONObject().put("gid", gid).put("date", date.toString()).put("t", System.currentTimeMillis());
            if ("check".equals(g.optString("type"))) op.put("kind", "set").put("v", toggle && p.done(g, date) ? JSONObject.NULL : Integer.valueOf(1));
            else op.put("kind", "add").put("v", g.optDouble("step", 1));
            prefs(c).edit().putString("ops", ops(c).put(op).toString()).commit();
        } catch (JSONException e) { throw new IllegalStateException(e); }
        Alarms.schedule(c);
        GoalWidget.refresh(c);
        MainActivity.opsChanged();
    }

    static boolean tappable(JSONObject g) {
        String t = g.optString("type");
        return t.equals("check") || t.equals("amount") || t.equals("limit");
    }
}
