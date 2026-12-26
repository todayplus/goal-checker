package io.github.todayplus.goalchecker;

import android.app.AlarmManager;
import android.app.NotificationManager;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.json.JSONException;
import org.json.JSONObject;

/** 웹 화면(native.js)이 부르는 함수들. 이름을 바꾸면 native.js도 함께 바꿔야 한다. */
public class Bridge {
    private final MainActivity a;
    Bridge(MainActivity a) { this.a = a; }

    @JavascriptInterface public String info() throws JSONException {
        NotificationManager nm = a.getSystemService(NotificationManager.class);
        AppWidgetManager w = AppWidgetManager.getInstance(a);
        return new JSONObject().put("version", BuildConfig.VERSION_CODE).put("name", BuildConfig.VERSION_NAME)
            .put("notif", nm.areNotificationsEnabled())
            .put("exact", Build.VERSION.SDK_INT < 31 || a.getSystemService(AlarmManager.class).canScheduleExactAlarms())
            .put("full", Build.VERSION.SDK_INT < 34 || nm.canUseFullScreenIntent())
            .put("loop", Store.prefs(a).getBoolean("loop", true))
            .put("canPin", w.isRequestPinAppWidgetSupported()).toString();
    }
    @JavascriptInterface public void sync(String state) {
        Alarms.ringDue(a); // 이전 자료로 울릴 것을 먼저 처리해, 방금 만든 목표의 지난 시각은 울리지 않게 한다.
        Store.setState(a, state);
        Alarms.schedule(a);
        GoalWidget.refresh(a);
    }
    @JavascriptInterface public String ops() { return Store.ops(a).toString(); }
    @JavascriptInterface public void ack(int n) { Store.ack(a, n); }
    @JavascriptInterface public String takeOpen() { String s = a.pendingOpen; a.pendingOpen = null; return s; }
    @JavascriptInterface public String takeImport() { String s = a.pendingImport; a.pendingImport = null; return s; }
    @JavascriptInterface public void setLoop(boolean on) { Store.prefs(a).edit().putBoolean("loop", on).apply(); }
    @JavascriptInterface public void askNotif() { a.runOnUiThread(a::askNotif); }
    @JavascriptInterface public void pinWidget() { a.runOnUiThread(() -> AppWidgetManager.getInstance(a).requestPinAppWidget(new ComponentName(a, GoalWidget.class), null, null)); }
    @JavascriptInterface public void authorize() { a.runOnUiThread(a::authorize); }
    @JavascriptInterface public void save(String name, String text, String mime) { a.runOnUiThread(() -> a.save(name, text, mime)); }

    @JavascriptInterface public void settings(String which) {
        Uri me = Uri.parse("package:" + a.getPackageName());
        Intent i = which.equals("full") && Build.VERSION.SDK_INT >= 34 ? new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, me)
            : which.equals("exact") && Build.VERSION.SDK_INT >= 31 ? new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, me)
            : new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, a.getPackageName());
        a.runOnUiThread(() -> a.startActivity(i));
    }

    @JavascriptInterface public void share(String name, String text, String mime) {
        File f = new File(new File(a.getCacheDir(), "share"), new File(name).getName());
        f.getParentFile().mkdirs();
        try (FileOutputStream o = new FileOutputStream(f)) { o.write(text.getBytes(StandardCharsets.UTF_8)); }
        catch (IOException e) { a.toast("공유하지 못했습니다."); return; }
        Uri u = FileProvider.getUriForFile(a, a.getPackageName() + ".files", f);
        Intent i = new Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        i.setClipData(android.content.ClipData.newRawUri(null, u));
        a.runOnUiThread(() -> a.startActivity(Intent.createChooser(i, null)));
    }
}
