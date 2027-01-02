package lt.dovilismalinauskas.srtvertejas;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Locale;
import org.json.JSONObject;

/** Shows the page of the program, which runs inside the app as a library. */
public class MainActivity extends Activity {
    private static final int PICK = 1, SAVE = 2;
    private static final String INSTALL = "lt.dovilismalinauskas.srtvertejas.INSTALL";
    private static String address; // one server for the life of the process
    private WebView web;
    private ValueCallback<Uri[]> picked;
    private byte[] saving;

    static native String serve(String dir, String locale);

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (address == null) {
            System.loadLibrary("program");
            address = serve(getFilesDir().getPath(), Locale.getDefault().toLanguageTag());
        }
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.dark));
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        web.addJavascriptInterface(new Bridge(), "Android");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if ("127.0.0.1".equals(r.getUrl().getHost())) return false;
                visit(r.getUrl());
                return true;
            }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                recreate();
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> done, FileChooserParams p) {
                if (picked != null) picked.onReceiveValue(null);
                picked = done;
                // Every file is offered: Android does not know the types of many subtitles and films.
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(i, PICK);
                } catch (ActivityNotFoundException e) {
                    picked = null;
                    return false;
                }
                return true;
            }
        });
        setContentView(web);
        web.loadUrl(address);
    }

    @Override protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }

    @Override public void onBackPressed() {
        web.evaluateJavascript("(d => d && d.open ? (d.close(), true) : false)(document.getElementById('dlg'))", r -> {
            if (!"true".equals(r)) moveTaskToBack(true);
        });
    }

    private void visit(Uri u) {
        if (!"https".equals(u.getScheme())) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u));
        } catch (ActivityNotFoundException e) {
            // no browser
        }
    }

    /** Gives the downloaded app to the system. It asks the user, then closes this app and installs the new one. */
    private void install() {
        try {
            File apk = new File(getFilesDir(), "update.apk");
            PackageInstaller all = getPackageManager().getPackageInstaller();
            PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            p.setAppPackageName(getPackageName());
            try (PackageInstaller.Session s = all.openSession(all.createSession(p))) {
                try (InputStream i = new FileInputStream(apk); OutputStream o = s.openWrite("app", 0, apk.length())) {
                    byte[] b = new byte[1 << 16];
                    for (int n; (n = i.read(b)) > 0; ) o.write(b, 0, n);
                    s.fsync(o);
                }
                Intent back = new Intent(this, MainActivity.class).setAction(INSTALL);
                int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                s.commit(PendingIntent.getActivity(this, 0, back, flags).getIntentSender());
            }
        } catch (Exception e) {
            installed(String.valueOf(e.getMessage()));
        }
    }

    private void installed(String error) {
        runOnUiThread(() -> web.evaluateJavascript("androidInstall(" + JSONObject.quote(error) + ")", null));
    }

    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        if (!INSTALL.equals(i.getAction())) return;
        int status = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (ask != null) startActivity(ask);
        } else if (status == PackageInstaller.STATUS_FAILURE_ABORTED) {
            installed(""); // the user said no
        } else if (status != PackageInstaller.STATUS_SUCCESS) {
            installed(String.valueOf(i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)));
        }
    }

    private void saved(String name) {
        saving = null;
        web.evaluateJavascript("androidSaved(" + (name == null ? "null" : JSONObject.quote(name)) + ")", null);
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        if (code == PICK && picked != null) {
            Uri[] out = null;
            if (result == RESULT_OK && data != null) {
                ClipData c = data.getClipData();
                if (c != null) {
                    out = new Uri[c.getItemCount()];
                    for (int i = 0; i < out.length; i++) out[i] = c.getItemAt(i).getUri();
                } else if (data.getData() != null) out = new Uri[] {data.getData()};
            }
            picked.onReceiveValue(out);
            picked = null;
        } else if (code == SAVE) {
            Uri u = result == RESULT_OK && data != null ? data.getData() : null;
            if (u == null || saving == null) {
                saved(null);
                return;
            }
            try (OutputStream o = getContentResolver().openOutputStream(u)) {
                o.write(saving);
            } catch (Exception e) {
                saved(null);
                return;
            }
            String name = u.getLastPathSegment();
            try (Cursor c = getContentResolver().query(u, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                if (c != null && c.moveToFirst()) name = c.getString(0);
            } catch (Exception e) {
                // the last part of the address will do
            }
            saved(name);
        }
    }

    /** What the page may ask from the app. Only the program's own page is ever shown here. */
    private class Bridge {
        @JavascriptInterface public void open(String url) { runOnUiThread(() -> visit(Uri.parse(url))); }

        @JavascriptInterface public void save(String name, String data) {
            byte[] b = Base64.decode(data, Base64.DEFAULT);
            runOnUiThread(() -> {
                saving = b;
                try {
                    startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/octet-stream").putExtra(Intent.EXTRA_TITLE, name), SAVE);
                } catch (ActivityNotFoundException e) {
                    saved(null);
                }
            });
        }

        @JavascriptInterface public void install() { new Thread(MainActivity.this::install).start(); }

        @JavascriptInterface public void quit() {
            runOnUiThread(() -> {
                finishAndRemoveTask();
                System.exit(0);
            });
        }
    }
}
