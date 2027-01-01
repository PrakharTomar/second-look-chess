// Newer Android versions always draw apps behind the system bars. This keeps the page clear of the bars,
// the camera cutout and the keyboard; the bars show the page's own background. License: GPL-3.0-or-later.
package app.secondlook.chess;

import android.app.Activity;
import android.os.Build;
import android.view.View;
import android.view.WindowInsets;

public final class Edge {
    public static void fit(Activity a) {
        if (Build.VERSION.SDK_INT < 35) return;
        View content = a.findViewById(android.R.id.content);
        content.setOnApplyWindowInsetsListener((v, w) -> {
            android.graphics.Insets i = w.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsets.CONSUMED;
        });
        content.requestApplyInsets();
    }
}
