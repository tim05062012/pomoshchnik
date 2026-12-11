package ru.pomoshchnik.assistant;

import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.Locale;

@CapacitorPlugin(name = "Tts")
public class TtsPlugin extends Plugin {
    private TextToSpeech tts;
    private boolean ready = false;

    @Override
    public void load() {
        tts = new TextToSpeech(getContext(), status -> {
            if (status != TextToSpeech.SUCCESS || tts == null) return;
            ready = true;
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override
                public void onStart(String utteranceId) {
                }

                @Override
                public void onDone(String utteranceId) {
                    if (getActivity() != null) {
                        getActivity().runOnUiThread(() -> notifyListeners("done", new JSObject()));
                    }
                }

                @Override
                public void onError(String utteranceId) {
                    if (getActivity() != null) {
                        getActivity().runOnUiThread(() -> notifyListeners("done", new JSObject()));
                    }
                }
            });
        });
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text");
        String language = call.getString("language");
        Double rate = call.getDouble("rate");
        if (text == null || text.trim().isEmpty()) {
            call.reject("Text is empty");
            return;
        }
        if (!ready || tts == null) {
            call.reject("Text-to-speech is not ready");
            return;
        }
        if (language != null && !language.isEmpty()) {
            Locale locale = Locale.forLanguageTag(language);
            int result = tts.setLanguage(locale);
            if (result == TextToSpeech.LANG_MISSING_DATA || result == TextToSpeech.LANG_NOT_SUPPORTED) {
                tts.setLanguage(Locale.getDefault());
            }
        }
        tts.setSpeechRate(rate == null ? 1.0f : rate.floatValue());
        tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "assistant-" + System.currentTimeMillis());
        call.resolve(new JSObject().put("speaking", true));
    }

    @PluginMethod
    public void stop(PluginCall call) {
        if (tts != null) tts.stop();
        call.resolve(new JSObject().put("stopped", true));
    }

    @Override
    protected void handleOnDestroy() {
        if (tts != null) {
            tts.stop();
            tts.shutdown();
            tts = null;
        }
    }
}
