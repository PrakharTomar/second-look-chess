// Second Look for Android: a WebView shell that serves the review app from the
// APK's assets, so it works fully offline. License: GPL-3.0-or-later.
package app.secondlook.chess;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import android.net.Uri;
import android.os.Bundle;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.util.Arrays;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

public class MainActivity extends Activity {
    static final String HOST = "appassets.androidplatform.net";
    static final int BG = 0xff000000;
    WebView web;
    String pending;
    boolean loaded;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Window w = getWindow();
        w.getDecorView().setBackgroundColor(BG);
        try {
            w.getClass().getMethod("setStatusBarColor", int.class).invoke(w, BG);
            w.getClass().getMethod("setNavigationBarColor", int.class).invoke(w, BG);
        } catch (Throwable ignored) { }

        web = new WebView(this);
        web.setBackgroundColor(BG);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);
        web.addJavascriptInterface(new Bridge(), "AndroidBridge");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, String url) {
                return serve(url);
            }
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                Uri u = Uri.parse(url);
                if (HOST.equals(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }
            @Override
            public void onPageFinished(WebView view, String url) {
                loaded = true;
                deliver();
            }
        });
        setContentView(web);
        // Builds for newer Android versions draw behind the system bars; Edge keeps the page clear of them.
        try { Class.forName("app.secondlook.chess.Edge").getMethod("fit", Activity.class).invoke(null, this); } catch (Throwable ignored) { }
        web.loadUrl("https://" + HOST + "/index.html");
        handle(getIntent());
        // Look for new releases in the background, and set up the notification channel for them.
        UpdateCheck.ensureChannel(this);
        UpdateCheck.schedule(this);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handle(intent);
    }

    @Override
    public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        // Let the page close an open sheet or menu first; otherwise go back a page, then leave the app.
        try {
            java.lang.reflect.Method ev = WebView.class.getMethod("evaluateJavascript", String.class, android.webkit.ValueCallback.class);
            ev.invoke(web, "(window.secondLookBack&&window.secondLookBack())?'1':'0'", new android.webkit.ValueCallback<String>() {
                public void onReceiveValue(String v) { if (v == null || !v.contains("1")) fallbackBack(); }
            });
        } catch (Throwable t) { fallbackBack(); }
    }

    void fallbackBack() {
        if (web != null && web.canGoBack()) web.goBack(); else moveTaskToBack(true);
    }

    // A PGN shared from another app as text, or opened as a file.
    void handle(Intent i) {
        if (i == null) return;
        if (UpdateCheck.ACTION_OPEN.equals(i.getAction())) { openUpdate = true; deliver(); return; }
        String text = null;
        if (Intent.ACTION_SEND.equals(i.getAction())) {
            CharSequence t = i.getCharSequenceExtra(Intent.EXTRA_TEXT);
            if (t != null) text = t.toString();
            else {
                Object o = i.getParcelableExtra(Intent.EXTRA_STREAM);
                if (o instanceof Uri) text = readUri((Uri) o);
            }
        } else if (Intent.ACTION_VIEW.equals(i.getAction()) && i.getData() != null) {
            text = readUri(i.getData());
        }
        if (text != null && text.trim().length() > 0) {
            pending = text.length() > 200000 ? text.substring(0, 200000) : text;
            deliver();
        }
    }

    String readUri(Uri u) {
        try {
            InputStream in = getContentResolver().openInputStream(u);
            if (in == null) return null;
            byte[] b = readAll(in, 400000);
            return new String(b, "UTF-8");
        } catch (Exception e) {
            return null;
        }
    }

    boolean openUpdate;

    void deliver() {
        if (loaded && openUpdate && web != null) {
            openUpdate = false;
            web.loadUrl("javascript:(function(){var f=function(){if(window.secondLookOpenUpdate)window.secondLookOpenUpdate();else setTimeout(f,200)};f()})()");
        }
        if (!loaded || pending == null || web == null) return;
        String enc = Uri.encode(pending).replace("'", "%27");
        pending = null;
        web.loadUrl("javascript:(function(){var t=decodeURIComponent('" + enc
            + "');var f=function(){if(window.secondLookReceive)window.secondLookReceive(t);else setTimeout(f,200)};f()})()");
    }

    void setBars(String status, String nav, boolean light) {
        try {
            Window w = getWindow();
            int sc = android.graphics.Color.parseColor(status.trim()), nc = android.graphics.Color.parseColor(nav.trim());
            w.addFlags(0x80000000);                 // FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS
            w.clearFlags(0x04000000 | 0x08000000);  // FLAG_TRANSLUCENT_STATUS and _NAVIGATION
            w.getClass().getMethod("setStatusBarColor", int.class).invoke(w, sc);
            w.getClass().getMethod("setNavigationBarColor", int.class).invoke(w, nc);
            try { w.getClass().getMethod("setNavigationBarContrastEnforced", boolean.class).invoke(w, false); } catch (Throwable ignored) { }
            try { w.getClass().getMethod("setNavigationBarDividerColor", int.class).invoke(w, nc); } catch (Throwable ignored) { }
            int f = w.getDecorView().getSystemUiVisibility() & ~(0x2000 | 0x10);
            if (light) {
                if (Build.VERSION.SDK_INT >= 23) f |= 0x2000;   // dark status bar icons
                if (Build.VERSION.SDK_INT >= 26) f |= 0x10;     // dark navigation bar icons
            }
            w.getDecorView().setSystemUiVisibility(f);
            w.getDecorView().setBackgroundColor(sc);
            if (web != null) web.setBackgroundColor(sc);
        } catch (Throwable ignored) { }
    }

    WebResourceResponse serve(String url) {
        Uri u = Uri.parse(url);
        if (!HOST.equals(u.getHost())) return null;
        String path = u.getPath();
        if (path == null || path.equals("/") || path.length() == 0) path = "/index.html";
        path = path.substring(1);
        if (path.contains("..")) return null;
        try {
            InputStream in = getAssets().open("www/" + path);
            return new WebResourceResponse(mime(path), "UTF-8", in);
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "UTF-8", new java.io.ByteArrayInputStream(new byte[0]));
        }
    }

    static String mime(String p) {
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "text/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".wasm")) return "application/wasm";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".svg")) return "image/svg+xml";
        return "text/plain";
    }

    static byte[] readAll(InputStream in, int max) throws java.io.IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0 && out.size() < max) out.write(buf, 0, n);
        in.close();
        return out.toByteArray();
    }

    // Network reads for importing games: only the two public game APIs are allowed.
    final ConcurrentHashMap<String, String> results = new ConcurrentHashMap<String, String>();
    final AtomicInteger nextId = new AtomicInteger(1);

    // Where updates are published (GitHub Releases), set at build time.
    static final String REPO = BuildInfo.UPDATE_REPO;

    static boolean allowed(String url) {
        return url.startsWith("https://api.chess.com/pub/") || url.startsWith("https://lichess.org/api/")
            || (REPO.length() > 0 && url.equals("https://api.github.com/repos/" + REPO + "/releases/latest"));
    }

    String versionName() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; }
        catch (Exception e) { return "0"; }
    }

    // ---- in-app update: download the release APK, check it, hand it to the installer ----
    final ConcurrentHashMap<String, String> updates = new ConcurrentHashMap<String, String>();

    void download(String id, String url, String name) {
        File out = new File(UpdateFiles.dir(this), name);
        File part = new File(UpdateFiles.dir(this), name + ".part");
        HttpURLConnection c = null;
        try {
            for (File old : UpdateFiles.dir(this).listFiles()) old.delete();
            String at = url;
            for (int hop = 0; ; hop++) {
                c = (HttpURLConnection) new URL(at).openConnection();
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout(15000);
                c.setReadTimeout(30000);
                c.setRequestProperty("User-Agent", "SecondLook/" + versionName() + " (Android; open-source chess review)");
                int code = c.getResponseCode();
                if (code >= 300 && code < 400 && hop < 5) {
                    String next = c.getHeaderField("Location");
                    c.disconnect(); c = null;
                    if (next == null || !next.startsWith("https://")) throw new java.io.IOException("bad redirect");
                    at = next;
                    continue;
                }
                if (code != 200) throw new java.io.IOException("HTTP " + code);
                break;
            }
            long total = c.getContentLength();
            if (total > 80L * 1024 * 1024) throw new java.io.IOException("too large");
            InputStream in = c.getInputStream();
            FileOutputStream fo = new FileOutputStream(part);
            byte[] buf = new byte[65536];
            long got = 0;
            int n;
            while ((n = in.read(buf)) > 0) {
                fo.write(buf, 0, n);
                got += n;
                if (got > 80L * 1024 * 1024) throw new java.io.IOException("too large");
                updates.put(id, "running|" + got + "|" + total);
            }
            fo.close(); in.close();
            if (!part.renameTo(out)) throw new java.io.IOException("could not save");
            String problem = check(out);
            if (problem != null) { out.delete(); updates.put(id, "failed|" + problem); return; }
            updates.put(id, "done|" + name);
        } catch (Exception e) {
            part.delete();
            updates.put(id, "failed|" + e.getClass().getSimpleName() + (e.getMessage() == null ? "" : ": " + e.getMessage()));
        } finally {
            if (c != null) c.disconnect();
        }
    }

    // The update must be this same app, newer, and signed with the same key.
    @SuppressWarnings("deprecation")
    String check(File apk) {
        try {
            PackageManager pm = getPackageManager();
            PackageInfo mine = pm.getPackageInfo(getPackageName(), PackageManager.GET_SIGNATURES);
            PackageInfo it = pm.getPackageArchiveInfo(apk.getPath(), PackageManager.GET_SIGNATURES);
            if (it == null) return "not a valid app file";
            if (!getPackageName().equals(it.packageName)) return "a different app";
            if (it.versionCode <= mine.versionCode) return "not newer than this version";
            if (it.signatures == null || !Arrays.equals(sigs(it.signatures), sigs(mine.signatures))) return "signed with a different key";
            return null;
        } catch (Exception e) {
            return "could not be checked";
        }
    }

    static String[] sigs(Signature[] s) {
        String[] out = new String[s.length];
        for (int i = 0; i < s.length; i++) out[i] = s[i].toCharsString();
        Arrays.sort(out);
        return out;
    }

    String install(String name) {
        if (!UpdateFiles.validName(name) || !new File(UpdateFiles.dir(this), name).isFile()) return "missing";
        if (Build.VERSION.SDK_INT >= 26) {
            boolean ok = true;
            try { ok = (Boolean) PackageManager.class.getMethod("canRequestPackageInstalls").invoke(getPackageManager()); }
            catch (Throwable ignored) { }
            if (!ok) {
                Intent s = new Intent("android.settings.MANAGE_UNKNOWN_APP_SOURCES", Uri.parse("package:" + getPackageName()));
                try { startActivity(s); } catch (Exception e) { return "failed"; }
                return "permission";
            }
        }
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(Uri.parse("content://" + UpdateFiles.AUTHORITY + "/" + name), "application/vnd.android.package-archive");
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        try { startActivity(i); } catch (Exception e) { return "failed"; }
        return "ok";
    }

    String fetch(String url, String accept) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(15000);
            c.setReadTimeout(25000);
            c.setInstanceFollowRedirects(false);
            c.setRequestProperty("Accept", accept == null ? "application/json" : accept);
            c.setRequestProperty("User-Agent", "SecondLook/" + versionName() + " (Android; open-source chess review)");
            int code = c.getResponseCode();
            InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
            String body = in == null ? "" : new String(readAll(in, 6000000), "UTF-8");
            return code + "\n" + body;
        } catch (Exception e) {
            return "0\n" + e.getClass().getSimpleName();
        } finally {
            if (c != null) c.disconnect();
        }
    }

    class Bridge {
        @JavascriptInterface
        public String appVersion() { return versionName(); }

        // The page tells the app its own colours, so the status bar and the navigation bar
        // match the top bar and the tab bar and the app reads as one full-screen surface.
        @JavascriptInterface
        public void systemBars(final String status, final String nav, final boolean light) {
            runOnUiThread(new Runnable() { public void run() { setBars(status, nav, light); } });
        }

        @JavascriptInterface
        public String updateRepo() { return REPO; }

        @JavascriptInterface
        public String updateStart(final String url, final String version) {
            final String id = String.valueOf(nextId.getAndIncrement());
            final String name = "SecondLook-" + version + ".apk";
            if (REPO.length() == 0 || url == null || !UpdateFiles.validName(name)
                || !url.startsWith("https://github.com/" + REPO + "/releases/download/") || !url.endsWith(".apk")) {
                updates.put(id, "failed|blocked");
                return id;
            }
            updates.put(id, "running|0|-1");
            new Thread(new Runnable() { public void run() { download(id, url, name); } }).start();
            return id;
        }

        @JavascriptInterface
        public String updateStatus(String id) {
            String r = updates.get(id);
            return r == null ? "" : r;
        }

        @JavascriptInterface
        public String updateInstall(String name) { return install(name); }

        @JavascriptInterface
        public void openUrl(String url) {
            if (REPO.length() == 0 || url == null || !url.startsWith("https://github.com/" + REPO + "/releases")) return;
            try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception ignored) { }
        }

        @JavascriptInterface
        public String httpStart(final String url, final String accept) {
            final String id = String.valueOf(nextId.getAndIncrement());
            if (url == null || !allowed(url)) { results.put(id, "0\nblocked"); return id; }
            new Thread(new Runnable() {
                public void run() { results.put(id, fetch(url, accept)); }
            }).start();
            return id;
        }

        @JavascriptInterface
        public String httpResult(String id) {
            String r = results.remove(id);
            return r == null ? "" : r;
        }

        @JavascriptInterface
        public void copy(final String text) {
            runOnUiThread(new Runnable() {
                public void run() {
                    ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                    cm.setPrimaryClip(ClipData.newPlainText("Annotated PGN", text));
                    Toast.makeText(MainActivity.this, "Copied", Toast.LENGTH_SHORT).show();
                }
            });
        }

        // Share a review picture or a backup file the page made.
        @JavascriptInterface
        public void shareFile(final String name, final String type, final String base64, final String text) {
            if (!UpdateFiles.validShare(name) || base64 == null || base64.length() > 60000000) return;
            try {
                FileOutputStream o = new FileOutputStream(new File(UpdateFiles.shared(MainActivity.this), name));
                o.write(android.util.Base64.decode(base64, 0));
                o.close();
            } catch (Exception e) { return; }
            runOnUiThread(new Runnable() {
                public void run() {
                    Uri u = Uri.parse("content://" + UpdateFiles.AUTHORITY + "/" + name);
                    Intent i = new Intent(Intent.ACTION_SEND);
                    i.setType(name.endsWith(".png") ? "image/png" : "application/json");
                    i.putExtra(Intent.EXTRA_STREAM, u);
                    if (text != null && text.length() > 0) i.putExtra(Intent.EXTRA_TEXT, text);
                    i.setClipData(ClipData.newRawUri("Second Look", u));
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(Intent.createChooser(i, "Share"));
                }
            });
        }

        @JavascriptInterface
        public void share(final String text) {
            runOnUiThread(new Runnable() {
                public void run() {
                    Intent i = new Intent(Intent.ACTION_SEND);
                    i.setType("text/plain");
                    i.putExtra(Intent.EXTRA_TEXT, text);
                    startActivity(Intent.createChooser(i, "Share annotated PGN"));
                }
            });
        }
    }
}
