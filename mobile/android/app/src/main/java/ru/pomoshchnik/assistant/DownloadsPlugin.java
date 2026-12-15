package ru.pomoshchnik.assistant;

import android.content.ContentUris;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;

@CapacitorPlugin(name = "Downloads")
public class DownloadsPlugin extends Plugin {
    @PluginMethod
    public void list(PluginCall call) {
        try {
            JSArray items = new JSArray();
            if (Build.VERSION.SDK_INT >= 29) {
                String[] projection = new String[] {
                        MediaStore.Downloads._ID,
                        MediaStore.Downloads.DISPLAY_NAME,
                        MediaStore.Downloads.SIZE,
                        MediaStore.Downloads.MIME_TYPE,
                        MediaStore.Downloads.DATE_MODIFIED
                };
                try (Cursor cursor = getContext().getContentResolver().query(
                        MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                        projection,
                        null,
                        null,
                        MediaStore.Downloads.DATE_MODIFIED + " DESC")) {
                    if (cursor != null) {
                        int limit = 0;
                        while (cursor.moveToNext() && limit < 200) {
                            limit++;
                            long id = cursor.getLong(0);
                            String name = cursor.getString(1) == null ? "file" : cursor.getString(1);
                            long size = cursor.getLong(2);
                            String mime = cursor.getString(3) == null ? "*/*" : cursor.getString(3);
                            long modified = cursor.getLong(4) * 1000L;
                            Uri uri = ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, id);
                            JSONObject item = new JSONObject();
                            item.put("name", name);
                            item.put("size", size);
                            item.put("mime", mime);
                            item.put("modified", modified);
                            item.put("uri", uri.toString());
                            items.put(item);
                        }
                    }
                }
            } else {
                File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                List<File> files = new ArrayList<>();
                if (dir != null && dir.exists()) {
                    File[] listed = dir.listFiles();
                    if (listed != null) files.addAll(Arrays.asList(listed));
                }
                files.sort(Comparator.comparingLong(File::lastModified).reversed());
                int limit = 0;
                for (File file : files) {
                    if (!file.isFile() || limit++ >= 200) continue;
                    JSONObject item = new JSONObject();
                    item.put("name", file.getName());
                    item.put("size", file.length());
                    item.put("mime", guessMime(file.getName()));
                    item.put("modified", file.lastModified());
                    item.put("uri", Uri.fromFile(file).toString());
                    items.put(item);
                }
            }
            JSObject result = new JSObject();
            result.put("files", items);
            call.resolve(result);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot list Downloads" : error.getMessage());
        }
    }

    private static String guessMime(String name) {
        String lower = name.toLowerCase();
        if (lower.endsWith(".pdf")) return "application/pdf";
        if (lower.endsWith(".docx")) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
        if (lower.endsWith(".xlsx")) return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
        if (lower.endsWith(".pptx")) return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".txt") || lower.endsWith(".md")) return "text/plain";
        if (lower.endsWith(".zip")) return "application/zip";
        return "*/*";
    }

    @PluginMethod
    public void open(PluginCall call) {
        String uriString = call.getString("uri", "");
        String mime = call.getString("mime", "*/*");
        if (uriString.isEmpty()) {
            call.reject("File URI is missing");
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW);
                intent.setDataAndType(Uri.parse(uriString), mime == null || mime.isEmpty() ? "*/*" : mime);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
                call.resolve(new JSObject().put("ok", true));
            } catch (Exception error) {
                call.reject("No app can open this file");
            }
        });
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String uriString = call.getString("uri", "");
        if (uriString.isEmpty()) {
            call.reject("File URI is missing");
            return;
        }
        try {
            Uri uri = Uri.parse(uriString);
            if ("content".equals(uri.getScheme())) {
                getContext().getContentResolver().delete(uri, null, null);
            } else {
                File file = new File(uri.getPath() == null ? "" : uri.getPath());
                if (!file.delete()) throw new Exception("Cannot delete file");
            }
            call.resolve(new JSObject().put("ok", true));
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot delete file" : error.getMessage());
        }
    }
}
