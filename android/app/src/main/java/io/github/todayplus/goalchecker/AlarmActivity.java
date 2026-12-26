package io.github.todayplus.goalchecker;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Intent;
import android.graphics.Typeface;
import android.os.Bundle;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.lang.ref.WeakReference;
import java.time.LocalDate;
import org.json.JSONObject;

/** 잠금 화면 위에 뜨는 알람 화면 */
public class AlarmActivity extends Activity {
    private static WeakReference<AlarmActivity> current = new WeakReference<>(null);
    private String gid;

    static void closeFor(String gid) {
        AlarmActivity a = current.get();
        if (a != null && gid.equals(a.gid)) a.runOnUiThread(a::finish);
    }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        current = new WeakReference<>(this);
        draw();
    }
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); draw(); }

    private void draw() {
        gid = getIntent().getStringExtra("gid");
        LocalDate date = LocalDate.parse(getIntent().getStringExtra("date"));
        JSONObject g = Store.plan(this).goal(gid);
        if (g == null) { finish(); return; }
        LinearLayout v = new LinearLayout(this);
        v.setOrientation(LinearLayout.VERTICAL);
        v.setGravity(Gravity.CENTER);
        v.setPadding(dp(28), dp(28), dp(28), dp(28));
        v.addView(text(g.optString("emoji"), 64, R.color.ink, false));
        v.addView(text(g.optString("name"), 28, R.color.ink, true));
        String cue = g.optString("cue");
        v.addView(text(cue.isEmpty() ? "목표를 실천할 시간이에요." : cue, 17, R.color.dim, false));
        if (Store.tappable(g)) button(v, Alarms.label(g), true, () -> sendBroadcast(Alarms.about(this, AlarmReceiver.class, "tap", gid, date)));
        else button(v, "기록하기", true, () -> {
            Alarms.dismiss(this, gid);
            getSystemService(KeyguardManager.class).requestDismissKeyguard(this, null);
            startActivity(Alarms.about(this, MainActivity.class, "open", gid, date));
        });
        button(v, "10분 뒤 다시", false, () -> sendBroadcast(Alarms.about(this, AlarmReceiver.class, "snooze", gid, date)));
        button(v, "끄기", false, () -> Alarms.dismiss(this, gid));
        setContentView(v);
    }

    private void button(LinearLayout v, String s, boolean main, Runnable r) {
        TextView t = text(s, 18, main ? R.color.on : R.color.ink, true);
        t.setBackgroundResource(main ? R.drawable.w_btn_on : R.drawable.w_btn);
        t.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(60));
        p.topMargin = dp(main ? 36 : 12);
        t.setOnClickListener(x -> { r.run(); finish(); });
        v.addView(t, p);
    }
    private TextView text(String s, int sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s); t.setTextSize(sp); t.setTextColor(getColor(color)); t.setGravity(Gravity.CENTER);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }
    private int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }
}
