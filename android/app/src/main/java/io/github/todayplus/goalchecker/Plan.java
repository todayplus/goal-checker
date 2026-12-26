package io.github.todayplus.goalchecker;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** 웹 화면이 넘겨준 목표 사본으로 알람 시각과 위젯 내용을 계산한다. 판정 규칙은 core.js와 같아야 한다. */
final class Plan {
    final JSONObject state;

    Plan(String json) {
        JSONObject s;
        try { s = new JSONObject(json); } catch (JSONException e) { s = new JSONObject(); }
        state = s;
    }

    List<JSONObject> goals() {
        List<JSONObject> out = new ArrayList<>();
        JSONArray a = state.optJSONArray("goals");
        for (int i = 0; a != null && i < a.length(); i++) out.add(a.optJSONObject(i));
        return out;
    }

    JSONObject goal(String id) {
        for (JSONObject g : goals()) if (g.optString("id").equals(id)) return g;
        return null;
    }

    JSONObject log(JSONObject g, LocalDate d) {
        JSONObject l = state.optJSONObject("logs");
        l = l == null ? null : l.optJSONObject(g.optString("id") + "|" + d);
        return l == null ? new JSONObject() : l;
    }

    static boolean has(JSONObject o, String k) { return o.has(k) && !o.isNull(k); }

    boolean done(JSONObject g, LocalDate d) {
        JSONObject l = log(g, d);
        if (!has(l, "v")) return false;
        double v = l.optDouble("v"), target = g.optDouble("target", 1);
        switch (g.optString("type")) {
            case "stage": return true;
            case "limit": return v <= target;
            case "check": return v >= 1;
            default: return v >= target;
        }
    }

    static boolean weekly(JSONObject g) { return "week".equals(g.optJSONObject("freq").optString("kind")); }

    boolean due(JSONObject g, LocalDate d) {
        if (d.isBefore(LocalDate.parse(g.optString("start")))) return false;
        if (has(g, "end") && d.isAfter(LocalDate.parse(g.optString("end")))) return false;
        if (weekly(g)) return true;
        JSONArray days = g.optJSONObject("freq").optJSONArray("days");
        int w = d.getDayOfWeek().getValue() % 7; // 일요일 0
        for (int i = 0; days != null && i < days.length(); i++) if (days.optInt(i) == w) return true;
        return false;
    }

    int weekCount(JSONObject g, LocalDate d) {
        LocalDate m = d.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
        int n = 0;
        for (int i = 0; i < 7; i++) if (done(g, m.plusDays(i))) n++;
        return n;
    }

    /** 이날은 더 알릴 필요가 없는지 */
    boolean settled(JSONObject g, LocalDate d) {
        JSONObject l = log(g, d);
        if (l.optBoolean("skip")) return true;
        if ("limit".equals(g.optString("type")) ? has(l, "v") : done(g, d)) return true;
        return weekly(g) && weekCount(g, d) >= g.optJSONObject("freq").optInt("times");
    }

    /** after 다음으로 알람이 울릴 시각. 없으면 null */
    LocalDateTime next(LocalDateTime after) {
        for (int i = 0; i < 400; i++) {
            LocalDate d = after.toLocalDate().plusDays(i);
            LocalDateTime best = null;
            for (JSONObject g : goals()) {
                if (!due(g, d) || settled(g, d)) continue;
                JSONArray r = g.optJSONArray("reminders");
                for (int k = 0; r != null && k < r.length(); k++) {
                    LocalDateTime t = d.atTime(LocalTime.parse(r.optString(k)));
                    if (t.isAfter(after) && (best == null || t.isBefore(best))) best = t;
                }
            }
            if (best != null) return best;
        }
        return null;
    }

    /** 그 시각에 울려야 하는 목표들 */
    List<JSONObject> at(LocalDateTime t) {
        List<JSONObject> out = new ArrayList<>();
        for (JSONObject g : goals()) {
            if (!due(g, t.toLocalDate()) || settled(g, t.toLocalDate())) continue;
            JSONArray r = g.optJSONArray("reminders");
            for (int k = 0; r != null && k < r.length(); k++) if (t.toLocalTime().equals(LocalTime.parse(r.optString(k)))) { out.add(g); break; }
        }
        return out;
    }

    /** {달성, 전체}. core.js의 dayScore와 같다. */
    int[] score(LocalDate d) {
        int due = 0, ok = 0;
        for (JSONObject g : goals()) {
            if ("stage".equals(g.optString("type")) || !due(g, d) || log(g, d).optBoolean("skip")) continue;
            boolean y = done(g, d);
            if (weekly(g) && !y) continue;
            due++;
            if (y) ok++;
        }
        return new int[] {ok, due};
    }

    void apply(JSONObject op) {
        try {
            JSONObject logs = state.optJSONObject("logs");
            if (logs == null) state.put("logs", logs = new JSONObject());
            String key = op.getString("gid") + "|" + op.getString("date");
            JSONObject l = logs.optJSONObject(key);
            if (l == null) logs.put(key, l = new JSONObject());
            if ("add".equals(op.getString("kind"))) l.put("v", Math.round((l.optDouble("v", 0) + op.getDouble("v")) * 100) / 100.0);
            else l.put("v", op.isNull("v") ? JSONObject.NULL : op.get("v"));
            l.put("skip", false);
        } catch (JSONException e) { throw new IllegalStateException(e); }
    }

    static String num(double v) { return v == Math.rint(v) ? String.valueOf((long) v) : String.valueOf(v); }
}
