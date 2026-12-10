package ru.pomoshchnik.assistant;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.security.MessageDigest;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;

@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {
    private static final String RELEASES_API =
            "https://api.github.com/repos/tim05062012/pomoshchnik/releases/latest";
    private final OkHttpClient client = new OkHttpClient();

    private String versionName() {
        try {
            return getContext().getPackageManager()
                    .getPackageInfo(getContext().getPackageName(), 0).versionName;
        } catch (Exception error) {
            return "0.0.0";
        }
    }

    @PluginMethod
    public void current(PluginCall call) {
        int code = 0;
        try {
            PackageInfo info = getContext().getPackageManager()
                    .getPackageInfo(getContext().getPackageName(), 0);
            code = Build.VERSION.SDK_INT >= 28 ? (int) info.getLongVersionCode() : info.versionCode;
        } catch (Exception ignored) {
        }
        call.resolve(new JSObject()
                .put("version", versionName())
                .put("versionCode", code));
    }

    @PluginMethod
    public void check(PluginCall call) {
        new Thread(() -> {
            try {
                Request request = new Request.Builder()
                        .url(RELEASES_API)
                        .header("Accept", "application/vnd.github+json")
                        .header("User-Agent", "Assistant-Android")
                        .build();
                Response response = client.newCall(request).execute();
                if (!response.isSuccessful() || response.body() == null) {
                    call.reject("GitHub API HTTP " + response.code());
                    return;
                }
                JSONObject release = new JSONObject(response.body().string());
                String tag = release.optString("tag_name", "").replaceFirst("^v", "");
                JSONArray assets = release.optJSONArray("assets");
                String url = null;
                long size = 0;
                if (assets != null) {
                    for (int index = 0; index < assets.length(); index++) {
                        JSONObject asset = assets.getJSONObject(index);
                        String name = asset.optString("name", "");
                        if (name.startsWith("Assistant-Android-") && name.endsWith(".apk")) {
                            url = asset.optString("browser_download_url", null);
                            size = asset.optLong("size", 0);
                            break;
                        }
                    }
                }
                call.resolve(new JSObject()
                        .put("supported", true)
                        .put("currentVersion", versionName())
                        .put("latestVersion", tag)
                        .put("url", url)
                        .put("size", size)
                        .put("notes", release.optString("body", "")));
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "Update check failed" : error.getMessage());
            }
        }).start();
    }

    @SuppressWarnings("deprecation")
    private Signature[] signers(PackageInfo info) {
        if (Build.VERSION.SDK_INT >= 28) {
            if (info == null || info.signingInfo == null) return new Signature[0];
            return info.signingInfo.getApkContentsSigners();
        }
        if (info == null || info.signatures == null) return new Signature[0];
        return info.signatures;
    }

    private boolean sameSignature(File apk) {
        try {
            PackageManager manager = getContext().getPackageManager();
            int flags = Build.VERSION.SDK_INT >= 28
                    ? PackageManager.GET_SIGNING_CERTIFICATES
                    : PackageManager.GET_SIGNATURES;
            PackageInfo current = manager.getPackageInfo(getContext().getPackageName(), flags);
            PackageInfo archive = manager.getPackageArchiveInfo(apk.getAbsolutePath(), flags);
            if (archive == null || current == null) return false;
            Signature[] currentSigners = signers(current);
            Signature[] archiveSigners = signers(archive);
            if (currentSigners.length == 0 || archiveSigners.length == 0) return false;
            return MessageDigest.isEqual(
                    currentSigners[0].toByteArray(),
                    archiveSigners[0].toByteArray());
        } catch (Exception error) {
            return false;
        }
    }

    private void openInstallSettings() {
        try {
            Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
            intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        } catch (Exception ignored) {
        }
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.isEmpty()) {
            call.reject("Update URL is missing");
            return;
        }
        if (Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls()) {
            openInstallSettings();
            call.resolve(new JSObject()
                    .put("ok", false)
                    .put("needsPermission", true)
                    .put("message", "Разрешите установку из этого источника и нажмите «Обновить» снова."));
            return;
        }

        File target = new File(getContext().getCacheDir(), "assistant-update.apk");
        Request request = new Request.Builder()
                .url(url)
                .header("User-Agent", "Assistant-Android")
                .build();

        client.newCall(request).enqueue(new okhttp3.Callback() {
            @Override
            public void onFailure(okhttp3.Call failed, java.io.IOException error) {
                call.reject(error.getMessage() == null ? "Download failed" : error.getMessage());
            }

            @Override
            public void onResponse(okhttp3.Call current, Response response) {
                try {
                    if (!response.isSuccessful() || response.body() == null) {
                        call.reject("Download HTTP " + response.code());
                        return;
                    }
                    long total = response.body().contentLength();
                    InputStream input = response.body().byteStream();
                    FileOutputStream output = new FileOutputStream(target);
                    byte[] buffer = new byte[64 * 1024];
                    long written = 0;
                    int read;
                    while ((read = input.read(buffer)) != -1) {
                        output.write(buffer, 0, read);
                        written += read;
                        if (total > 0) {
                            int percent = (int) (written * 100 / total);
                            JSObject progress = new JSObject()
                                    .put("percent", percent)
                                    .put("written", written)
                                    .put("total", total);
                            getActivity().runOnUiThread(() -> notifyListeners("progress", progress));
                        }
                    }
                    output.flush();
                    output.close();
                    response.close();

                    if (!sameSignature(target)) {
                        target.delete();
                        call.reject("Подпись APK не совпадает с установленным приложением");
                        return;
                    }

                    Uri uri = FileProvider.getUriForFile(
                            getContext(),
                            getContext().getPackageName() + ".fileprovider",
                            target);
                    Intent intent = new Intent(Intent.ACTION_VIEW);
                    intent.setDataAndType(uri, "application/vnd.android.package-archive");
                    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(intent);
                    getActivity().runOnUiThread(() -> call.resolve(new JSObject()
                            .put("ok", true)
                            .put("path", target.getAbsolutePath())));
                } catch (Exception error) {
                    call.reject(error.getMessage() == null ? "Install failed" : error.getMessage());
                }
            }
        });
    }
}
