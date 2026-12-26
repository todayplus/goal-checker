package io.github.todayplus.goalchecker;

import static org.junit.Assert.*;

import java.time.LocalDate;
import java.time.LocalDateTime;
import org.json.JSONObject;
import org.junit.Test;

public class PlanTest {
    private static final String ALL = "{\"kind\":\"days\",\"days\":[0,1,2,3,4,5,6]}";
    private static String goal(String id, String type, String freq, String rem, String extra) {
        return "{\"id\":\"" + id + "\",\"name\":\"n\",\"type\":\"" + type + "\",\"target\":2,\"step\":0.1,\"start\":\"2026-12-01\",\"end\":null,\"freq\":" + freq + ",\"reminders\":[" + rem + "]" + extra + "}";
    }
    private static Plan plan(String logs, String... goals) { return new Plan("{\"goals\":[" + String.join(",", goals) + "],\"logs\":{" + logs + "}}"); }
    private static LocalDateTime t(String s) { return LocalDateTime.parse(s); }

    @Test public void 다음_알람은_가장_이른_시각이다() {
        Plan p = plan("", goal("a", "check", ALL, "\"20:00\",\"08:00\"", ""), goal("b", "check", ALL, "\"08:00\"", ""));
        assertEquals(t("2026-12-26T08:00"), p.next(t("2026-12-26T07:59:59")));
        assertEquals(2, p.at(t("2026-12-26T08:00")).size());
        assertEquals(t("2026-12-26T20:00"), p.next(t("2026-12-26T08:00")));
        assertEquals(t("2026-12-27T08:00"), p.next(t("2026-12-26T20:00:01")));
    }
    @Test public void 끝낸_날과_휴식한_날은_건너뛴다() {
        Plan p = plan("\"a|2026-12-26\":{\"v\":1},\"a|2026-12-27\":{\"v\":null,\"skip\":true}", goal("a", "check", ALL, "\"08:00\"", ""));
        assertEquals(t("2026-12-28T08:00"), p.next(t("2026-12-26T00:00")));
    }
    @Test public void 요일과_기간을_지킨다() {
        Plan p = plan("", goal("a", "check", "{\"kind\":\"days\",\"days\":[0]}", "\"08:00\"", "").replace("\"end\":null", "\"end\":\"2026-12-31\""));
        assertEquals(t("2026-12-27T08:00"), p.next(t("2026-12-21T09:00"))); // 일요일
        assertNull(p.next(t("2026-12-27T08:00")));
    }
    @Test public void 주_n회를_채우면_다음_주에_울린다() {
        Plan p = plan("\"a|2026-12-21\":{\"v\":1},\"a|2026-12-22\":{\"v\":1}", goal("a", "check", "{\"kind\":\"week\",\"times\":2}", "\"08:00\"", ""));
        assertEquals(t("2026-12-28T08:00"), p.next(t("2026-12-23T00:00")));
    }
    @Test public void 상한_목표는_기록하면_끝난_것으로_본다() {
        Plan p = plan("\"a|2026-12-26\":{\"v\":5}", goal("a", "limit", ALL, "\"08:00\"", ""));
        assertTrue(p.settled(p.goal("a"), LocalDate.parse("2026-12-26")));
        assertFalse(p.done(p.goal("a"), LocalDate.parse("2026-12-26")));
    }
    @Test public void 버튼_기록을_더하고_점수를_센다() throws Exception {
        LocalDate d = LocalDate.parse("2026-12-26");
        Plan p = plan("", goal("a", "amount", ALL, "", ""), goal("b", "check", ALL, "", ""), goal("c", "stage", ALL, "", ""));
        for (int i = 0; i < 3; i++) p.apply(new JSONObject("{\"gid\":\"a\",\"date\":\"2026-12-26\",\"kind\":\"add\",\"v\":0.1}"));
        assertEquals("0.3", Plan.num(p.log(p.goal("a"), d).getDouble("v")));
        p.apply(new JSONObject("{\"gid\":\"b\",\"date\":\"2026-12-26\",\"kind\":\"set\",\"v\":1}"));
        assertArrayEquals(new int[] {1, 2}, p.score(d));
        p.apply(new JSONObject("{\"gid\":\"b\",\"date\":\"2026-12-26\",\"kind\":\"set\",\"v\":null}"));
        assertArrayEquals(new int[] {0, 2}, p.score(d));
    }
    @Test public void 빈_자료도_안전하다() { assertNull(new Plan("{}").next(t("2026-12-26T00:00"))); assertNull(new Plan("깨짐").goal("a")); }
}
