package com.nocta.calendar;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Process;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JsResult;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileReader;
import java.io.PrintWriter;
import java.io.StringWriter;

public class MainActivity extends Activity {
    static final String START_URL = "https://nocta-calendar.nocta-calendar.workers.dev/";
    static final String CHANNEL_ID = "nocta.reminders";

    private FrameLayout root;
    private WebView webView;
    private SpeechBridge speech;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Thread.setDefaultUncaughtExceptionHandler((thread, error) -> {
            saveCrash(error);
            Process.killProcess(Process.myPid());
            System.exit(10);
        });

        createNotificationChannel();

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(10, 11, 13));
        setContentView(root);

        String previous = readCrash();
        if (previous != null && savedInstanceState == null) {
            showTextScreen("Nocta wurde beim letzten Start beendet", previous, true);
            return;
        }

        try {
            startBrowser();
        } catch (Throwable error) {
            saveCrash(error);
            showTextScreen("Nocta konnte nicht starten", stackTrace(error), true);
        }
    }

    private void startBrowser() {
        if (webView != null) {
            root.removeView(webView);
            webView.destroy();
            webView = null;
        }

        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(10, 11, 13));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportZoom(false);
        settings.setLoadWithOverviewMode(false);
        settings.setUseWideViewPort(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSaveFormData(false);
        settings.setUserAgentString(settings.getUserAgentString() + " NoctaAndroid/1.2");

        speech = new SpeechBridge(this, webView);
        webView.addJavascriptInterface(speech, "noctaAndroid");
        webView.addJavascriptInterface(new ReminderBridge(this), "noctaAndroidNotifications");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                injectBridge(view);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                injectBridge(view);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String host = uri.getHost();
                if (host != null && host.equals("nocta-calendar.nocta-calendar.workers.dev")) {
                    return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) {
                }
                return true;
            }

            @Override
            public void onReceivedError(
                    WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    showTextScreen(
                            "Keine Verbindung",
                            "Nocta konnte die Seite nicht laden.\n\n"
                                    + (error == null ? "" : error.getDescription())
                                    + "\n\nPrüfe deine Verbindung und tippe auf Neu laden.",
                            false);
                }
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // The WebView renderer died (usually GPU/memory). Recover instead
                // of letting the whole app disappear.
                if (webView != null) {
                    webView.destroy();
                    webView = null;
                }
                recreate();
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onJsConfirm(
                    WebView view, String url, String message, final JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle("Nocta")
                        .setMessage(message)
                        .setPositiveButton("Allow", (dialog, which) -> result.confirm())
                        .setNegativeButton("Cancel", (dialog, which) -> result.cancel())
                        .setOnCancelListener(dialog -> result.cancel())
                        .show();
                return true;
            }

            @Override
            public boolean onJsAlert(
                    WebView view, String url, String message, final JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle("Nocta")
                        .setMessage(message)
                        .setPositiveButton("OK", (dialog, which) -> result.confirm())
                        .setOnCancelListener(dialog -> result.confirm())
                        .show();
                return true;
            }

            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                try {
                    request.grant(request.getResources());
                } catch (Exception ignored) {
                }
            }
        });

        root.addView(
                webView,
                new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        webView.loadUrl(START_URL);
    }

    /** Exposes the same contract as the iPad and Mac apps. */
    private void injectBridge(WebView view) {
        String js =
                "(function(){"
                        + "if(window.noctaNative){return;}"
                        + "window.noctaNative={"
                        + "version:'1.2',platform:'android',"
                        + "speechStart:function(l){try{noctaAndroid.start(l||'en-US');}catch(e){}},"
                        + "speechStop:function(){try{noctaAndroid.stop();}catch(e){}},"
                        + "scheduleNotifications:function(json){try{noctaAndroidNotifications.sync(json);}catch(e){}}"
                        + "};"
                        + "window.dispatchEvent(new Event('nocta:bridge-ready'));"
                        + "})();";
        view.evaluateJavascript(js, null);
    }

    private void createNotificationChannel() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "Reminders", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("Event reminders from Nocta");
        manager.createNotificationChannel(channel);
    }

    /** Native error / crash screen so failures are visible instead of silent. */
    private void showTextScreen(String title, String detail, boolean crash) {
        root.removeAllViews();
        if (webView != null) {
            webView.destroy();
            webView = null;
        }

        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setPadding(48, 72, 48, 48);
        column.setBackgroundColor(Color.rgb(10, 11, 13));

        TextView heading = new TextView(this);
        heading.setText(title);
        heading.setTextColor(Color.rgb(237, 237, 237));
        heading.setTextSize(20);
        column.addView(heading);

        TextView body = new TextView(this);
        body.setText(detail);
        body.setTextColor(Color.rgb(160, 160, 165));
        body.setTextSize(12);
        body.setPadding(0, 18, 0, 24);
        ScrollView scroll = new ScrollView(this);
        scroll.addView(body);
        column.addView(
                scroll,
                new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        Button action = new Button(this);
        action.setText(crash ? "Trotzdem starten" : "Neu laden");
        action.setAllCaps(false);
        action.setOnClickListener(v -> {
            if (crash) clearCrash();
            root.removeAllViews();
            try {
                startBrowser();
            } catch (Throwable error) {
                saveCrash(error);
                showTextScreen("Nocta konnte nicht starten", stackTrace(error), true);
            }
        });
        column.addView(action);

        root.addView(column);
    }

    private File crashFile() {
        return new File(getFilesDir(), "last-crash.txt");
    }

    private void saveCrash(Throwable error) {
        try (PrintWriter writer = new PrintWriter(crashFile())) {
            writer.print(stackTrace(error));
        } catch (Exception ignored) {
        }
    }

    private String readCrash() {
        File file = crashFile();
        if (!file.exists()) return null;
        try (BufferedReader reader = new BufferedReader(new FileReader(file))) {
            StringBuilder builder = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) {
                builder.append(line).append('\n');
            }
            return builder.toString();
        } catch (Exception error) {
            return null;
        }
    }

    private void clearCrash() {
        //noinspection ResultOfMethodCallIgnored
        crashFile().delete();
    }

    private static String stackTrace(Throwable error) {
        StringWriter writer = new StringWriter();
        error.printStackTrace(new PrintWriter(writer));
        return writer.toString();
    }

    @Override
    public void onBackPressed() {
        finish();
    }

    @Override
    protected void onPause() {
        if (webView != null) {
            webView.onPause();
            webView.pauseTimers();
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.resumeTimers();
            webView.onResume();
        }
    }

    @Override
    protected void onDestroy() {
        if (speech != null) speech.destroy();
        if (webView != null) {
            root.removeView(webView);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
