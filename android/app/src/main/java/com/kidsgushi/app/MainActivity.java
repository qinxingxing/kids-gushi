package com.kidsgushi.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.util.Locale;
import org.json.JSONObject;

public class MainActivity extends Activity {

    private WebView webView;
    private TextToSpeech tts;
    private volatile boolean ttsReady = false;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowFileAccessFromFileURLs(true);
        settings.setAllowUniversalAccessFromFileURLs(true);
        settings.setMediaPlaybackRequiresUserGesture(false);

        webView.setWebViewClient(new WebViewClient());
        webView.addJavascriptInterface(new AndroidTTSBridge(), "AndroidTTS");

        initTTS();
        webView.loadUrl("file:///android_asset/www/index.html");
    }

    private void initTTS() {
        tts = new TextToSpeech(this, status -> {
            if (status == TextToSpeech.SUCCESS) {
                int res = tts.setLanguage(Locale.SIMPLIFIED_CHINESE);
                if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                    tts.setLanguage(Locale.CHINESE);
                }
                tts.setPitch(1.06f);
                ttsReady = true;
            }
        });

        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override
            public void onStart(String utteranceId) {
                notifyJs("window.__onAndroidTTSStart && window.__onAndroidTTSStart(" + JSONObject.quote(utteranceId) + ");");
            }

            @Override
            public void onDone(String utteranceId) {
                notifyJs("window.__onAndroidTTSDone && window.__onAndroidTTSDone(" + JSONObject.quote(utteranceId) + ");");
            }

            @Override
            @Deprecated
            public void onError(String utteranceId) {
                notifyJs("window.__onAndroidTTSError && window.__onAndroidTTSError(" + JSONObject.quote(utteranceId) + ");");
            }

            @Override
            public void onError(String utteranceId, int errorCode) {
                notifyJs("window.__onAndroidTTSError && window.__onAndroidTTSError(" + JSONObject.quote(utteranceId) + ");");
            }
        });
    }

    private void notifyJs(final String js) {
        runOnUiThread(() -> {
            if (webView != null) {
                webView.evaluateJavascript(js, null);
            }
        });
    }

    public class AndroidTTSBridge {
        @JavascriptInterface
        public void speak(String text, float rate, String utteranceId) {
            if (tts == null || !ttsReady) {
                notifyJs("window.__onAndroidTTSError && window.__onAndroidTTSError(" + JSONObject.quote(utteranceId) + ");");
                return;
            }
            tts.setSpeechRate(Math.max(0.4f, Math.min(2.0f, rate)));
            tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId);
        }

        @JavascriptInterface
        public void stop() {
            if (tts != null) {
                tts.stop();
            }
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        String checkJs = "(function(){" +
                "var modals=document.querySelectorAll('.modal-backdrop:not(.hidden)');" +
                "if(modals.length>0){var c=modals[modals.length-1].querySelector('.modal-close');if(c){c.click();return 'handled';}}" +
                "var rv=document.getElementById('readerView');" +
                "if(rv && !rv.classList.contains('hidden')){var b=document.getElementById('backHomeBtn');if(b){b.click();return 'handled';}}" +
                "return 'exit';" +
                "})()";
        webView.evaluateJavascript(checkJs, value -> {
            if (value == null || !value.contains("handled")) {
                MainActivity.super.onBackPressed();
            }
        });
    }

    @Override
    protected void onDestroy() {
        if (tts != null) {
            tts.stop();
            tts.shutdown();
        }
        super.onDestroy();
    }
}
