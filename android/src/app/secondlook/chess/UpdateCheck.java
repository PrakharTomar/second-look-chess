// Second Look for Android: looks for a newer release on GitHub every few hours, even when
// the app is closed, and posts a notification when one is out. Tapping it opens the app's
// update sheet. License: GPL-3.0-or-later.
package app.secondlook.chess;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.os.Build;
import android.os.SystemClock;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class UpdateCheck extends BroadcastReceiver {
    static final String ACTION_CHECK = "app.secondlook.chess.CHECK_UPDATE";
    static final String ACTION_OPEN = "app.secondlook.chess.OPEN_UPDATE";
    static final String CHANNEL = "updates";
    static final long EVERY = 3 * 60 * 60 * 1000L;   // about every three hours; Android may stretch it to save battery

    @Override
    public void onReceive(final Context ctx, Intent intent) {
        String a = intent == null ? null : intent.getAction();
        if (ACTION_CHECK.equals(a)) {
            final PendingResult done = goAsync();
            new Thread(new Runnable() { public void run() {
                try { check(ctx.getApplicationContext()); } catch (Throwable ignored) { } finally { done.finish(); }
            } }).start();
        } else if (Intent.ACTION_BOOT_COMPLETED.equals(a) || "android.intent.action.MY_PACKAGE_REPLACED".equals(a)) {
            schedule(ctx);
        }
    }

    static void schedule(Context ctx) {
        if (BuildInfo.UPDATE_REPO.length() == 0) return;
        try {
            Intent i = new Intent(ctx, UpdateCheck.class).setAction(ACTION_CHECK);
            PendingIntent pi = PendingIntent.getBroadcast(ctx, 1, i, PendingIntent.FLAG_UPDATE_CURRENT | 0x04000000 /* FLAG_IMMUTABLE */);
            AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            am.setInexactRepeating(AlarmManager.ELAPSED_REALTIME, SystemClock.elapsedRealtime() + 20 * 60 * 1000L, EVERY, pi);
        } catch (Throwable ignored) { }
    }

    // The notification channel; creating it is also when Android 13 and later ask whether the app may notify.
    static void ensureChannel(Context ctx) {
        if (Build.VERSION.SDK_INT < 26) return;
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            Class<?> c = Class.forName("android.app.NotificationChannel");
            Object ch = c.getConstructor(String.class, CharSequence.class, int.class).newInstance(CHANNEL, "App updates", 3);
            c.getMethod("setDescription", String.class).invoke(ch, "When a new version of Second Look is out");
            nm.getClass().getMethod("createNotificationChannel", c).invoke(nm, ch);
        } catch (Throwable ignored) { }
    }

    static String versionName(Context ctx) {
        try { return ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionName; } catch (Exception e) { return "0"; }
    }

    static boolean newer(String a, String b) {
        String[] pa = a.split("\\."), pb = b.split("\\.");
        for (int i = 0; i < Math.max(pa.length, pb.length); i++) {
            int x = i < pa.length ? num(pa[i]) : 0, y = i < pb.length ? num(pb[i]) : 0;
            if (x != y) return x > y;
        }
        return false;
    }
    static int num(String s) { try { return Integer.parseInt(s.replaceAll("\\D", "")); } catch (Exception e) { return 0; } }

    static void check(Context ctx) throws Exception {
        String repo = BuildInfo.UPDATE_REPO;
        if (repo.length() == 0) return;
        HttpURLConnection c = (HttpURLConnection) new URL("https://api.github.com/repos/" + repo + "/releases/latest").openConnection();
        c.setConnectTimeout(20000); c.setReadTimeout(20000);
        c.setRequestProperty("Accept", "application/vnd.github+json");
        c.setRequestProperty("User-Agent", "SecondLook/" + versionName(ctx) + " (Android; open-source chess review)");
        if (c.getResponseCode() != 200) return;
        InputStream in = c.getInputStream();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192]; int n;
        while ((n = in.read(buf)) > 0 && out.size() < 2_000_000) out.write(buf, 0, n);
        in.close();
        String json = out.toString("UTF-8");
        if (Pattern.compile("\"(draft|prerelease)\"\\s*:\\s*true").matcher(json).find()) return;
        String version = str(json, "tag_name").replaceFirst("^[vV]", "");
        if (!version.matches("\\d+(\\.\\d+){0,3}") || !newer(version, versionName(ctx))) return;
        // the release must carry the app file itself
        boolean hasApk = Pattern.compile("\"name\"\\s*:\\s*\"" + Pattern.quote("SecondLook-" + version + ".apk") + "\"").matcher(json).find();
        if (!hasApk) return;
        SharedPreferences p = ctx.getSharedPreferences("updates", Context.MODE_PRIVATE);
        if (version.equals(p.getString("notified", ""))) return;   // one notification per version
        notify(ctx, version, firstNote(str(json, "body")));
        p.edit().putString("notified", version).apply();
    }

    // A top-level string field of GitHub's JSON answer, unescaped; "" when it is missing.
    static String str(String json, String key) {
        Matcher m = Pattern.compile("\"" + key + "\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"").matcher(json);
        if (!m.find()) return "";
        String v = m.group(1);
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < v.length(); i++) {
            char ch = v.charAt(i);
            if (ch != '\\' || i + 1 >= v.length()) { sb.append(ch); continue; }
            char e = v.charAt(++i);
            if (e == 'n') sb.append('\n'); else if (e == 'r') { } else if (e == 't') sb.append(' ');
            else if (e == 'u' && i + 4 < v.length()) { try { sb.append((char) Integer.parseInt(v.substring(i + 1, i + 5), 16)); } catch (Exception x) { } i += 4; }
            else sb.append(e);
        }
        return sb.toString();
    }

    static String firstNote(String body) {
        for (String line : body.split("\n")) {
            String t = line.replaceAll("^[-*#\\s]+", "").trim();
            if (t.length() > 0 && !t.toLowerCase().startsWith("second look")) return t;
        }
        return "Tap to see what's new and update.";
    }

    static void notify(Context ctx, String version, String note) {
        ensureChannel(ctx);
        Intent open = new Intent(ctx, MainActivity.class).setAction(ACTION_OPEN).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent pi = PendingIntent.getActivity(ctx, 2, open, PendingIntent.FLAG_UPDATE_CURRENT | 0x04000000 /* FLAG_IMMUTABLE */);
        Notification.Builder b = new Notification.Builder(ctx)
            .setContentTitle("Second Look " + version + " is ready")
            .setContentText(note)
            .setContentIntent(pi)
            .setAutoCancel(true);
        b.setStyle(new Notification.BigTextStyle().bigText(note + "\nTap to see what's new and update."));
        try { Notification.Builder.class.getMethod("setChannelId", String.class).invoke(b, CHANNEL); } catch (Throwable ignored) { }
        boolean iconSet = false;
        try {
            Class<?> icon = Class.forName("android.graphics.drawable.Icon");
            Object ic = icon.getMethod("createWithBitmap", Bitmap.class).invoke(null, mark());
            Notification.Builder.class.getMethod("setSmallIcon", icon).invoke(b, ic);
            iconSet = true;
        } catch (Throwable ignored) { }
        if (!iconSet) b.setSmallIcon(ctx.getApplicationInfo().icon);
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        nm.notify(7, b.build());
    }

    // The status-bar icon: the app's mark (two squares and a ring) in white on transparent.
    static Bitmap mark() {
        int s = 96;
        Bitmap bm = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(bm);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(0xffffffff);
        cv.drawRoundRect(new RectF(10, 10, 46, 46), 5, 5, p);
        cv.drawRoundRect(new RectF(10, 50, 46, 86), 5, 5, p);
        cv.drawRoundRect(new RectF(50, 50, 86, 86), 5, 5, p);
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(8);
        cv.drawCircle(68, 28, 13, p);
        return bm;
    }
}
