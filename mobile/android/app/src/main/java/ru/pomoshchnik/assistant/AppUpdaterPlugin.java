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
    private static final String REPO = "tim05062012/pomoshchnik";
    private static final String RELEASES_LATEST = "https://github.com/" + REPO + "/releases/latest";
    private static final String RELEASES_API =
            "https://api.github.com/repos/" + REPO + "/releases/latest";
    private final OkHttpClient client = new OkHttpClient();

    private static final class UpdateAsset {
        final String version;
        final String url;
        final long size;
        final String notes;

        UpdateAsset(String version, String url, long size, String notes) {
            this.version = version;
            this.url = url;
            this.size = size;
            this.notes = notes;
        }
    }

    private Request.Builder githubRequest(String url) {
        return new Request.Builder()
                .url(url)
                .header("Accept", "application/vnd.github+json")
                .header("User-Agent", "Assistant-Android");
    }

    /**
     * GitHub redirects /releases/latest to /releases/tag/vX. This avoids the 60/hour
     * unauthenticated API limit that breaks update checks on shared IPs.
     */
    private UpdateAsset resolveByRedirect() throws Exception {
        Response response = client.newCall(githubRequest(RELEASES_LATEST).build()).execute();
        try {
            String finalUrl = response.request().url().toString();
            int index = finalUrl.indexOf("/releases/tag/");
            if (index < 0) return null;
            String version = finalUrl.substring(index + "/releases/tag/".length());
            if (version.startsWith("v")) version = version.substring(1);
            if (version.isEmpty()) return null;
            String assetUrl = "https://github.com/" + REPO + "/releases/download/v" + version
                    + "/Assistant-Android-" + version + ".apk";
            long size = 0;
            Response head = client.newCall(githubRequest(assetUrl).head().build()).execute();
            try {
                if (head.code() == 404) return null;
                if (head.isSuccessful() && head.body() != null && head.body().contentLength() > 0) {
                    size = head.body().contentLength();
                }
            } finally {
                head.close();
            }
            return new UpdateAsset(version, assetUrl, size, "");
        } finally {
            response.close();
        }
    }

    private UpdateAsset resolveByApi() throws Exception {
        Response response = client.newCall(githubRequest(RELEASES_API).build()).execute();
        try {
            if (!response.isSuccessful() || response.body() == null) return null;
            JSONObject release = new JSONObject(response.body().string());
            String version = release.optString("tag_name", "");
            if (version.startsWith("v")) version = version.substring(1);
            JSONArray assets = release.optJSONArray("assets");
            if (version.isEmpty() || assets == null) return null;
            for (int index = 0; index < assets.length(); index++) {
                JSONObject asset = assets.getJSONObject(index);
                String name = asset.optString("name", "");
                if (name.startsWith("Assistant-Android-") && name.endsWith(".apk")) {
                    return new UpdateAsset(
                            version,
                            asset.optString("browser_download_url", null),
                            asset.optLong("size", 0),
                            release.optString("body", ""));
                }
            }
            return null;
        } finally {
            response.close();
        }
    }

    private String versionName() {
        try {
            return getContext().getPackageManager()
                    .getPackageInfo(getContext().getPackageName(), 0).versionName;
        } catch (Exception error) {
            return "0.0.0";
        }
    }

    @PluginMethod
    public void deviceName(PluginCall call) {
        String model = Build.MODEL == null ? "" : Build.MODEL.trim();
        String maker = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER.trim();
        String name = model;
        if (!maker.isEmpty() && !model.toLowerCase().startsWith(maker.toLowerCase())) {
            name = maker + " " + model;
        }
        if (name.isEmpty()) name = "Android device";
        call.resolve(new JSObject().put("name", name));
    }

    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.isEmpty()) {
            call.reject("URL is missing");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot open URL" : error.getMessage());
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
            UpdateAsset asset = null;
            String lastError = null;
            try {
                asset = resolveByRedirect();
            } catch (Exception error) {
                lastError = error.getMessage();
            }
            if (asset == null) {
                try {
                    asset = resolveByApi();
                } catch (Exception error) {
                    lastError = error.getMessage();
                }
            }
            if (asset == null) {
                call.reject(lastError == null ? "Не удалось проверить обновления" : lastError);
                return;
            }
            call.resolve(new JSObject()
                    .put("supported", true)
                    .put("currentVersion", versionName())
                    .put("latestVersion", asset.version)
                    .put("url", asset.url)
                    .put("size", asset.size)
                    .put("notes", asset.notes));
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
