package ru.pomoshchnik.assistant;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.InputStreamReader;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

/**
 * Native streaming HTTP for SSE. Android WebView cannot read streaming
 * responses from fetch() and most LLM APIs do not allow browser CORS.
 */
@CapacitorPlugin(name = "StreamHttp")
public class StreamHttpPlugin extends Plugin {
    private final OkHttpClient client = new OkHttpClient.Builder()
            .connectTimeout(30, java.util.concurrent.TimeUnit.SECONDS)
            .readTimeout(0, java.util.concurrent.TimeUnit.SECONDS)
            .build();
    private final Map<String, Call> calls = new ConcurrentHashMap<>();

    private void emit(String event, JSObject payload) {
        if (getActivity() != null) {
            getActivity().runOnUiThread(() -> notifyListeners(event, payload));
        } else {
            notifyListeners(event, payload);
        }
    }

    @PluginMethod
    public void request(PluginCall call) {
        String url = call.getString("url");
        String body = call.getString("body", "");
        String requestId = call.getString("requestId", UUID.randomUUID().toString());
        if (url == null || url.isEmpty()) {
            call.reject("url is required");
            return;
        }

        Request.Builder builder = new Request.Builder()
                .url(url)
                .post(RequestBody.create(body, MediaType.parse("application/json; charset=utf-8")));

        JSObject headers = call.getObject("headers");
        if (headers != null) {
            java.util.Iterator<String> keys = headers.keys();
            while (keys.hasNext()) {
                String key = keys.next();
                Object value = headers.opt(key);
                if (value != null) builder.addHeader(key, String.valueOf(value));
            }
        }

        Call httpCall = client.newCall(builder.build());
        calls.put(requestId, httpCall);
        call.resolve(new JSObject().put("requestId", requestId));

        httpCall.enqueue(new Callback() {
            @Override
            public void onFailure(Call failed, java.io.IOException error) {
                calls.remove(requestId);
                emit("error", new JSObject()
                        .put("requestId", requestId)
                        .put("message", error.getMessage() == null ? "Network error" : error.getMessage()));
            }

            @Override
            public void onResponse(Call current, Response response) {
                try {
                    if (!response.isSuccessful()) {
                        String text = "";
                        if (response.body() != null) {
                            text = response.body().string();
                        }
                        emit("error", new JSObject()
                                .put("requestId", requestId)
                                .put("status", response.code())
                                .put("message", text.length() > 1500 ? text.substring(0, 1500) : text));
                        return;
                    }
                    if (response.body() == null) {
                        emit("error", new JSObject().put("requestId", requestId).put("message", "Empty response"));
                        return;
                    }
                    Reader reader = new InputStreamReader(response.body().byteStream(), StandardCharsets.UTF_8);
                    char[] buffer = new char[1024];
                    int read;
                    while ((read = reader.read(buffer)) != -1) {
                        if (calls.get(requestId) == null) break;
                        emit("chunk", new JSObject()
                                .put("requestId", requestId)
                                .put("text", new String(buffer, 0, read)));
                    }
                    reader.close();
                    emit("end", new JSObject().put("requestId", requestId));
                } catch (Exception error) {
                    emit("error", new JSObject()
                            .put("requestId", requestId)
                            .put("message", error.getMessage() == null ? "Stream error" : error.getMessage()));
                } finally {
                    calls.remove(requestId);
                    response.close();
                }
            }
        });
    }

    @PluginMethod
    public void abort(PluginCall call) {
        String requestId = call.getString("requestId");
        if (requestId != null) {
            Call httpCall = calls.remove(requestId);
            if (httpCall != null) httpCall.cancel();
        }
        call.resolve();
    }
}
