package com.nocta.calendar.watch;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JsResult;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

public class MainActivity extends Activity {
    static final String START_URL =
            "https://nocta-calendar.nocta-calendar.workers.dev/?watch=1";
    static final String CHANNEL_ID = "nocta.reminders";

    private FrameLayout root;
    private WebView webView;
    private SpeechBridge speech;
    private boolean watchDevice;
    private float lastBezelAngle = Float.NaN;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        watchDevice = getPackageManager().hasSystemFeature(PackageManager.FEATURE_WATCH);
        createNotificationChannel();

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(8, 9, 11));
        setContentView(root);

        webView = createWebView();

        if (watchDevice) {
            root.addView(
                    webView,
                    new FrameLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.MATCH_PARENT));
        } else {
            buildPreview();
        }

        webView.loadUrl(START_URL);
    }

    private WebView createWebView() {
        WebView view = new WebView(this);
        view.setBackgroundColor(Color.rgb(10, 11, 13));
        view.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings settings = view.getSettings();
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
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setUserAgentString(settings.getUserAgentString() + " NoctaWatch/1.0");

        speech = new SpeechBridge(this, view);
        view.addJavascriptInterface(speech, "noctaAndroid");
        view.addJavascriptInterface(new ReminderBridge(this), "noctaAndroidNotifications");

        view.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView webView, String url, android.graphics.Bitmap icon) {
                injectBridge(webView);
            }

            @Override
            public void onPageFinished(WebView webView, String url) {
                injectBridge(webView);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView webView, WebResourceRequest request) {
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
        });

        view.setWebChromeClient(new WebChromeClient() {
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

        return view;
    }

    private void injectBridge(WebView view) {
        String js =
                "(function(){"
                        + "if(window.noctaNative){return;}"
                        + "window.noctaNative={"
                        + "version:'1.0',platform:'watch',"
                        + "speechStart:function(l){try{noctaAndroid.start(l||'en-US');}catch(e){}},"
                        + "speechStop:function(){try{noctaAndroid.stop();}catch(e){}},"
                        + "scheduleNotifications:function(json){try{noctaAndroidNotifications.sync(json);}catch(e){}}"
                        + "};"
                        + "window.dispatchEvent(new Event('nocta:bridge-ready'));"
                        + "})();";
        view.evaluateJavascript(js, null);
    }

    /**
     * On a phone this shows the watch UI inside a round case so it can be
     * tested without a watch. On the watch the WebView fills the round screen.
     */
    private void buildPreview() {
        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setGravity(Gravity.CENTER_HORIZONTAL);
        column.setBackgroundColor(Color.rgb(8, 9, 11));
        column.setPadding(dp(16), dp(26), dp(16), dp(18));

        TextView title = new TextView(this);
        title.setText("NOCTA WATCH");
        title.setTextColor(Color.rgb(200, 241, 105));
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        title.setLetterSpacing(0.18f);
        column.addView(title);

        TextView subtitle = new TextView(this);
        subtitle.setText("Vorschau · Bezel am Rand drehen");
        subtitle.setTextColor(Color.rgb(110, 110, 118));
        subtitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        subtitle.setPadding(0, dp(4), 0, 0);
        column.addView(subtitle);

        int width = getResources().getDisplayMetrics().widthPixels;
        int size = Math.min(dp(360), width - dp(40));

        FrameLayout circle = new FrameLayout(this);
        GradientDrawable background = new GradientDrawable();
        background.setShape(GradientDrawable.OVAL);
        background.setColor(Color.rgb(10, 11, 13));
        background.setStroke(dp(2), Color.rgb(38, 39, 44));
        circle.setBackground(background);
        circle.setClipToOutline(true);

        LinearLayout.LayoutParams circleParams = new LinearLayout.LayoutParams(size, size);
        circleParams.topMargin = dp(18);
        column.addView(circle, circleParams);

        int inset = dp(20);
        FrameLayout.LayoutParams webParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
        webParams.setMargins(inset, inset, inset, inset);
        circle.addView(webView, webParams);

        circle.setOnTouchListener((view, event) -> handleBezelTouch(view, event));

        root.addView(
                column,
                new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private boolean handleBezelTouch(View view, MotionEvent event) {
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                lastBezelAngle = angleFor(view, event);
                return true;
            case MotionEvent.ACTION_MOVE: {
                float angle = angleFor(view, event);
                if (Float.isNaN(lastBezelAngle)) {
                    lastBezelAngle = angle;
                    return true;
                }
                float delta = angle - lastBezelAngle;
                while (delta > 180f) delta -= 360f;
                while (delta < -180f) delta += 360f;
                lastBezelAngle = angle;
                if (Math.abs(delta) > 0.6f) {
                    bezel(delta / 6f);
                }
                return true;
            }
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL:
                lastBezelAngle = Float.NaN;
                return true;
            default:
                return false;
        }
    }

    private float angleFor(View view, MotionEvent event) {
        float cx = view.getWidth() / 2f;
        float cy = view.getHeight() / 2f;
        return (float) Math.toDegrees(Math.atan2(event.getY() - cy, event.getX() - cx));
    }

    @Override
    public boolean onGenericMotionEvent(MotionEvent event) {
        if (event.getAction() == MotionEvent.ACTION_SCROLL) {
            float delta = event.getAxisValue(MotionEvent.AXIS_SCROLL);
            if (delta != 0f) {
                bezel(-delta * 4f);
                return true;
            }
        }
        return super.onGenericMotionEvent(event);
    }

    private void bezel(float delta) {
        if (webView == null) return;
        webView.evaluateJavascript(
                "window.__noctaBezel && window.__noctaBezel(" + delta + ")", null);
    }

    private void createNotificationChannel() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "Reminders", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("Event reminders from Nocta");
        manager.createNotificationChannel(channel);
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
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
