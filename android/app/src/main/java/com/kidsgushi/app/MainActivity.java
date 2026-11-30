package com.kidsgushi.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.media.AudioManager;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.util.List;
import java.util.Locale;
import org.json.JSONObject;

public class MainActivity extends Activity {

    private WebView webView;
    private TextToSpeech tts;
    private AudioManager audioManager;
    private volatile boolean ttsReady = false;
    private boolean triedFallbackEngine = false;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);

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

        initTTS(null);
        webView.loadUrl("file:///android_asset/www/index.html");
    }

    private void initTTS(final String enginePackage) {
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Exception ignored) {}
            ttsReady = false;
        }

        TextToSpeech.OnInitListener listener = status -> {
            if (status == TextToSpeech.SUCCESS && tts != null) {
                int res = setBestChineseLocale(tts);
                if (res >= 0) {
                    tts.setPitch(1.05f);
                    attachProgressListener(tts);
                    ttsReady = true;
                    return;
                }
            }
            // 鸿蒙/部分定制系统默认 TTS 引擎可能无中文数据，尝试切换已安装的其他中文引擎
            if (!triedFallbackEngine && tts != null) {
                triedFallbackEngine = true;
                String fallback = findAlternativeEngine(tts, enginePackage);
                if (fallback != null) {
                    runOnUiThread(() -> initTTS(fallback));
                    return;
                }
            }
            ttsReady = false;
        };

        if (enginePackage != null) {
            tts = new TextToSpeech(this, listener, enginePackage);
        } else {
            tts = new TextToSpeech(this, listener);
        }
    }

    private int setBestChineseLocale(TextToSpeech engine) {
        Locale[] candidates = new Locale[] {
            Locale.SIMPLIFIED_CHINESE,
            Locale.CHINA,
            new Locale("zh", "CN"),
            Locale.CHINESE
        };
        for (Locale loc : candidates) {
            int res = engine.setLanguage(loc);
            if (res != TextToSpeech.LANG_MISSING_DATA && res != TextToSpeech.LANG_NOT_SUPPORTED) {
                return res;
            }
        }
        return -1;
    }

    private String findAlternativeEngine(TextToSpeech current, String currentPkg) {
        List<TextToSpeech.EngineInfo> engines = current.getEngines();
        if (engines == null || engines.isEmpty()) return null;

        String[] preferred = new String[] {
            "com.huawei.tts",
            "com.huawei.hiai.tts",
            "com.iflytek.speechsuite",
            "com.iflytek.tts",
            "com.xiaomi.mibrain.speech",
            "com.baidu.duersdk.opensdk"
        };
        for (String pref : preferred) {
            for (TextToSpeech.EngineInfo info : engines) {
                if (info.name != null && info.name.equals(pref) && !info.name.equals(currentPkg)) {
                    return info.name;
                }
            }
        }
        String def = current.getDefaultEngine();
        for (TextToSpeech.EngineInfo info : engines) {
            if (info.name != null && !info.name.equals(def) && !info.name.equals(currentPkg)) {
                return info.name;
            }
        }
        return null;
    }

    private void attachProgressListener(TextToSpeech engine) {
        engine.setOnUtteranceProgressListener(new UtteranceProgressListener() {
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
        public boolean isReady() {
            return ttsReady && tts != null;
        }

        @JavascriptInterface
        public void speak(String text, float rate, String utteranceId) {
            if (tts == null || !ttsReady) {
                notifyJs("window.__onAndroidTTSError && window.__onAndroidTTSError(" + JSONObject.quote(utteranceId) + ");");
                return;
            }
            if (audioManager != null) {
                audioManager.requestAudioFocus(null, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK);
            }
            tts.setSpeechRate(Math.max(0.25f, Math.min(2.0f, rate)));

            // 显式指定 STREAM_MUSIC 与音量，解决鸿蒙/EMUI 部分机型 TTS 无声问题
            Bundle params = new Bundle();
            params.putInt(TextToSpeech.Engine.KEY_PARAM_STREAM, AudioManager.STREAM_MUSIC);
            params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 1.0f);
            params.putString(TextToSpeech.Engine.KEY_PARAM_UTTERANCE_ID, utteranceId);

            int code = tts.speak(text, TextToSpeech.QUEUE_FLUSH, params, utteranceId);
            if (code == TextToSpeech.ERROR) {
                notifyJs("window.__onAndroidTTSError && window.__onAndroidTTSError(" + JSONObject.quote(utteranceId) + ");");
            }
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
