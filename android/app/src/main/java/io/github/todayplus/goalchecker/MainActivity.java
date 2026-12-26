package io.github.todayplus.goalchecker;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.IntentSender;
import android.content.res.Configuration;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.ref.WeakReference;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.json.JSONObject;

/** 웹앱을 그대로 띄우는 화면. 화면 코드는 저장소에서 받으므로 웹과 함께 자동으로 업데이트된다. */
public class MainActivity extends Activity {
    private static final int FILE = 1, SAVE = 2, AUTH = 3, NOTIF = 4;
    private static WeakReference<MainActivity> current = new WeakReference<>(null);
    private WebView web;
    private ValueCallback<Uri[]> chooser;
    private String saveText;
    private boolean cacheOnly;
    String pendingImport, pendingOpen;

    static void opsChanged() { MainActivity a = current.get(); if (a != null) a.js("window.goalNativeEvent?.('ops')"); }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        current = new WeakReference<>(this);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.bg));
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.bg));
        root.addView(web);
        setContentView(root);
        fitSystemBars(root);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        web.addJavascriptInterface(new Bridge(this), "GoalNative");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (ours(r.getUrl())) return false;
                // 앱 화면이 아닌 주소는 브라우저에서 연다. 앱 기능은 우리 화면에만 열어 준다.
                try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (ActivityNotFoundException e) { toast("열 수 있는 앱이 없어요"); }
                return true;
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (!r.isForMainFrame()) return;
                Log.w("goal", "load " + e.getErrorCode() + " " + e.getDescription() + " retry=" + cacheOnly);
                if (!cacheOnly) {
                    // 연결이 없을 때 서비스워커가 늦게 깨어나면 여기로 온다. 저장해 둔 화면으로 한 번 더 연다.
                    cacheOnly = true;
                    v.getSettings().setCacheMode(WebSettings.LOAD_CACHE_ELSE_NETWORK);
                    v.post(() -> v.loadUrl(BuildConfig.BASE_URL));
                    return;
                }
                v.loadDataWithBaseURL(null, "<meta name=viewport content='width=device-width'><body style='font:17px sans-serif;padding:60px 24px;text-align:center;color:#566273'><h2>처음 한 번은 인터넷이 필요해요</h2><p>연결을 확인하고 앱을 다시 열어 주세요. 한 번 열고 나면 인터넷 없이도 쓸 수 있어요.</p>", "text/html", "utf-8", null);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = cb;
                start(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), FILE);
                return true;
            }
        });
        take(getIntent());
        web.loadUrl(BuildConfig.BASE_URL);
    }

    private static boolean ours(Uri u) {
        Uri b = Uri.parse(BuildConfig.BASE_URL);
        String p = String.valueOf(u.getPath());
        return b.getScheme().equals(u.getScheme()) && b.getAuthority().equals(u.getAuthority()) && (p.equals(b.getPath()) || p.equals(b.getPath() + "index.html"));
    }

    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); take(i); js("window.goalNativeEvent?.('intent')"); }

    private void take(Intent i) {
        if ("open".equals(i.getAction())) { pendingOpen = i.getStringExtra("gid"); if (pendingOpen != null) Alarms.dismiss(this, pendingOpen); }
        if (Intent.ACTION_SEND.equals(i.getAction())) {
            Uri u = i.getParcelableExtra(Intent.EXTRA_STREAM);
            try { pendingImport = u != null && "content".equals(u.getScheme()) ? read(u) : i.getStringExtra(Intent.EXTRA_TEXT); }
            catch (IOException | SecurityException e) { toast("파일을 읽지 못했습니다."); }
        }
        i.setAction(null); // 화면을 다시 만들 때 두 번 처리하지 않게 한다.
    }

    private String read(Uri u) throws IOException {
        try (InputStream in = getContentResolver().openInputStream(u)) {
            if (in == null) throw new IOException();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            for (int n; (n = in.read(buf)) > 0; ) { out.write(buf, 0, n); if (out.size() > 20_000_000) throw new IOException(); }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    @Override protected void onResume() { super.onResume(); web.onResume(); js("window.goalNativeEvent?.('resume')"); }
    @Override protected void onPause() { web.onPause(); super.onPause(); }
    @Override protected void onDestroy() { if (current.get() == this) current.clear(); web.destroy(); super.onDestroy(); }

    @Override public void onBackPressed() {
        web.evaluateJavascript("!!window.goalNativeBack?.()", r -> { if (!"true".equals(r)) moveTaskToBack(true); });
    }

    void js(String code) { runOnUiThread(() -> web.evaluateJavascript(code, null)); }
    void toast(String s) { runOnUiThread(() -> Toast.makeText(this, s, Toast.LENGTH_LONG).show()); }
    private void start(Intent i, int code) {
        try { startActivityForResult(i, code); }
        catch (ActivityNotFoundException e) { toast("파일을 고를 앱이 없어요"); onActivityResult(code, RESULT_CANCELED, null); }
    }

    void save(String name, String text, String mime) {
        saveText = text;
        start(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE, name), SAVE);
    }

    void askNotif() {
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[] {android.Manifest.permission.POST_NOTIFICATIONS}, NOTIF);
    }
    @Override public void onRequestPermissionsResult(int code, String[] p, int[] r) { js("window.goalNativeEvent?.('resume')"); }

    /** 구글 드라이브 권한. 한 번 허용하면 다음부터는 창 없이 이어진다. */
    void authorize() {
        AuthorizationRequest q = AuthorizationRequest.builder().setRequestedScopes(List.of(new Scope("https://www.googleapis.com/auth/drive.file"))).build();
        Identity.getAuthorizationClient(this).authorize(q).addOnSuccessListener(r -> {
            if (!r.hasResolution() || r.getPendingIntent() == null) { token(r, null); return; }
            try { startIntentSenderForResult(r.getPendingIntent().getIntentSender(), AUTH, null, 0, 0, 0); }
            catch (IntentSender.SendIntentException e) { token(null, "로그인 창을 열지 못했습니다."); }
        }).addOnFailureListener(e -> token(null, reason(e)));
    }
    private static String reason(Exception e) {
        int c = e instanceof ApiException ? ((ApiException) e).getStatusCode() : 0;
        return c == 16 ? "로그인 창이 닫혔습니다." : c == 7 ? "인터넷에 연결되지 않았습니다." : "구글 로그인을 하지 못했습니다. 클라이언트 등록을 확인해 주세요. (" + c + ")";
    }
    private void token(AuthorizationResult r, String error) {
        js("window.goalNativeToken?.(" + (r == null || r.getAccessToken() == null ? "null" : JSONObject.quote(r.getAccessToken())) + "," + (error == null ? "null" : JSONObject.quote(error)) + ")");
    }

    @Override protected void onActivityResult(int code, int result, Intent d) {
        super.onActivityResult(code, result, d);
        Uri u = result == RESULT_OK && d != null ? d.getData() : null;
        if (code == FILE && chooser != null) { chooser.onReceiveValue(u == null ? null : new Uri[] {u}); chooser = null; }
        if (code == SAVE) {
            if (u != null && saveText != null) try (OutputStream o = getContentResolver().openOutputStream(u, "wt")) { o.write(saveText.getBytes(StandardCharsets.UTF_8)); toast("저장했어요"); }
            catch (IOException | NullPointerException e) { toast("저장하지 못했습니다."); }
            saveText = null;
        }
        if (code == AUTH) try { token(Identity.getAuthorizationClient(this).getAuthorizationResultFromIntent(d), null); } catch (ApiException e) { token(null, reason(e)); }
    }

    private void fitSystemBars(View root) {
        boolean night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        if (Build.VERSION.SDK_INT < 30) {
            if (!night) root.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
            return;
        }
        getWindow().setDecorFitsSystemWindows(false);
        root.setOnApplyWindowInsetsListener((v, in) -> {
            Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsets.CONSUMED;
        });
        int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        root.post(() -> { WindowInsetsController c = root.getWindowInsetsController(); if (c != null) c.setSystemBarsAppearance(night ? 0 : light, light); });
    }
}
