package com.nocta.calendar.watch;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONObject;

import java.util.ArrayList;

public class SpeechBridge {
    private final Activity activity;
    private final WebView webView;
    private final Handler main = new Handler(Looper.getMainLooper());
    private SpeechRecognizer recognizer;
    private boolean listening = false;

    public SpeechBridge(Activity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
    }

    @JavascriptInterface
    public void start(final String lang) {
        main.post(() -> startInternal(lang));
    }

    @JavascriptInterface
    public void stop() {
        main.post(this::stopInternal);
    }

    private void startInternal(String lang) {
        if (activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                != PackageManager.PERMISSION_GRANTED) {
            activity.requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, 7);
            postError("Microphone access was denied. Allow it in Android settings.");
            return;
        }
        if (!SpeechRecognizer.isRecognitionAvailable(activity)) {
            postError("Android speech recognition is not available on this device.");
            return;
        }
        if (recognizer != null) {
            try {
                recognizer.destroy();
            } catch (Exception ignored) {
            }
            recognizer = null;
        }
        recognizer = SpeechRecognizer.createSpeechRecognizer(activity);
        recognizer.setRecognitionListener(new Listener());
        listening = true;
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, activity.getPackageName());
        try {
            recognizer.startListening(intent);
            post("ready", null);
        } catch (Exception error) {
            listening = false;
            postError(error.getMessage() == null ? "Could not start dictation." : error.getMessage());
        }
    }

    private void stopInternal() {
        if (recognizer != null && listening) {
            try {
                recognizer.stopListening();
            } catch (Exception ignored) {
            }
        }
    }

    private void post(String type, String text) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("type", type);
            if (text != null) payload.put("text", text);
            String js = "window.__noctaSpeechEvent && window.__noctaSpeechEvent(" + payload + ")";
            webView.post(() -> webView.evaluateJavascript(js, null));
        } catch (Exception ignored) {
        }
    }

    private void postError(String message) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("type", "error");
            payload.put("message", message);
            String js = "window.__noctaSpeechEvent && window.__noctaSpeechEvent(" + payload + ")";
            webView.post(() -> webView.evaluateJavascript(js, null));
            post("end", null);
        } catch (Exception ignored) {
        }
    }

    public void destroy() {
        if (recognizer != null) {
            try {
                recognizer.destroy();
            } catch (Exception ignored) {
            }
            recognizer = null;
        }
    }

    private class Listener implements RecognitionListener {
        @Override
        public void onReadyForSpeech(Bundle params) {
        }

        @Override
        public void onBeginningOfSpeech() {
        }

        @Override
        public void onRmsChanged(float rmsdB) {
        }

        @Override
        public void onBufferReceived(byte[] buffer) {
        }

        @Override
        public void onEndOfSpeech() {
        }

        @Override
        public void onError(int error) {
            listening = false;
            String message;
            switch (error) {
                case SpeechRecognizer.ERROR_NO_MATCH:
                case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                    message = "No speech detected. Try again a little closer to the mic.";
                    break;
                case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                    message = "Microphone access was denied.";
                    break;
                case SpeechRecognizer.ERROR_NETWORK:
                case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                    message = "Speech recognition needs a connection right now.";
                    break;
                default:
                    message = "Speech recognition stopped unexpectedly.";
                    break;
            }
            postError(message);
        }

        @Override
        public void onResults(Bundle results) {
            listening = false;
            post("final", best(results));
        }

        @Override
        public void onPartialResults(Bundle partialResults) {
            post("partial", best(partialResults));
        }

        @Override
        public void onEvent(int eventType, Bundle params) {
        }

        private String best(Bundle bundle) {
            ArrayList<String> matches = bundle.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            return matches == null || matches.isEmpty() ? "" : matches.get(0);
        }
    }
}
