package io.github.todayplus.goalchecker;

import android.app.Activity;
import android.os.Bundle;
import android.view.View;
import android.widget.FrameLayout;

/** 시험용: 홈 화면 대신 이 화면에 위젯을 그려 버튼까지 눌러 본다. */
public class WidgetPreview extends Activity {
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        FrameLayout f = new FrameLayout(this);
        int d = (int) getResources().getDisplayMetrics().density;
        f.setPadding(20 * d, 120 * d, 20 * d, 0);
        f.setBackgroundColor(0xFF607D8B);
        View v = GoalWidget.views(this, 4).apply(this, f);
        f.addView(v, new FrameLayout.LayoutParams(-1, 290 * d));
        setContentView(f);
    }
}
