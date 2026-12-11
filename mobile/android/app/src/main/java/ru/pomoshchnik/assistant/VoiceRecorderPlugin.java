package ru.pomoshchnik.assistant;

import android.Manifest;
import android.media.MediaRecorder;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONObject;

import java.io.File;

import okhttp3.MediaType;
import okhttp3.MultipartBody;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

@CapacitorPlugin(
        name = "VoiceRecorder",
        permissions = {
                @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
        }
)
public class VoiceRecorderPlugin extends Plugin {
    private final OkHttpClient client = new OkHttpClient();
    private MediaRecorder recorder;
    private File file;

    private void begin(PluginCall call) {
        try {
            if (recorder != null) {
                try {
                    recorder.release();
                } catch (Exception ignored) {
                }
                recorder = null;
            }
            file = new File(getContext().getCacheDir(), "voice-" + System.currentTimeMillis() + ".m4a");
            recorder = Build.VERSION.SDK_INT >= 31
                    ? new MediaRecorder(getContext())
                    : new MediaRecorder();
            recorder.setAudioSource(MediaRecorder.AudioSource.MIC);
            recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            recorder.setAudioSamplingRate(16000);
            recorder.setAudioEncodingBitRate(64000);
            recorder.setOutputFile(file.getAbsolutePath());
            recorder.prepare();
            recorder.start();
            call.resolve(new JSObject().put("started", true));
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot start recording" : error.getMessage());
        }
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "microphoneCallback");
            return;
        }
        begin(call);
    }

    @PermissionCallback
    private void microphoneCallback(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            begin(call);
        } else {
            call.reject("Microphone permission is required");
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        if (recorder == null || file == null) {
            call.reject("Recording is not running");
            return;
        }
        try {
            recorder.stop();
        } catch (Exception error) {
            try {
                recorder.release();
            } catch (Exception ignored) {
            }
            recorder = null;
            call.reject("Recording was too short");
            return;
        }
        try {
            recorder.release();
        } catch (Exception ignored) {
        }
        recorder = null;
        call.resolve(new JSObject()
                .put("path", file.getAbsolutePath())
                .put("size", file.length()));
    }

    @PluginMethod
    public void transcribe(PluginCall call) {
        String baseUrl = call.getString("url");
        String apiKey = call.getString("apiKey");
        String model = call.getString("model");
        String language = call.getString("language");
        String path = call.getString("path");
        if (baseUrl == null || baseUrl.isEmpty() || apiKey == null || apiKey.isEmpty()
                || path == null || path.isEmpty()) {
            call.reject("Voice transcription is not configured");
            return;
        }
        String endpoint = baseUrl.replaceAll("/+$", "");
        if (!endpoint.endsWith("/audio/transcriptions")) {
            endpoint += "/audio/transcriptions";
        }
        final String url = endpoint;
        final String chosenModel = model == null || model.isEmpty() ? "whisper-1" : model;
        final File audio = new File(path);
        if (!audio.exists()) {
            call.reject("Audio file is missing");
            return;
        }

        new Thread(() -> {
            try {
                RequestBody fileBody = RequestBody.create(audio, MediaType.parse("audio/mp4"));
                MultipartBody.Builder body = new MultipartBody.Builder()
                        .setType(MultipartBody.FORM)
                        .addFormDataPart("file", "voice.m4a", fileBody)
                        .addFormDataPart("model", chosenModel);
                if (language != null && !language.isEmpty() && !"auto".equals(language)) {
                    body.addFormDataPart("language", language);
                }
                Request request = new Request.Builder()
                        .url(url)
                        .header("Authorization", "Bearer " + apiKey)
                        .header("User-Agent", "Assistant-Android")
                        .post(body.build())
                        .build();
                Response response = client.newCall(request).execute();
                try {
                    String text = response.body() == null ? "" : response.body().string();
                    if (!response.isSuccessful()) {
                        call.reject("Voice HTTP " + response.code() + ": " + text.substring(0, Math.min(200, text.length())));
                        return;
                    }
                    JSONObject json = new JSONObject(text);
                    call.resolve(new JSObject().put("text", json.optString("text", "").trim()));
                } finally {
                    response.close();
                }
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "Transcription failed" : error.getMessage());
            }
        }).start();
    }
}
