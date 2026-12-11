package ru.pomoshchnik.assistant;

import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

@CapacitorPlugin(name = "ShareReceiver")
public class ShareReceiverPlugin extends Plugin {
    private static final int MAX_FILE = 12 * 1024 * 1024;
    private static final int MAX_FILES = 4;

    private static final class SharedFile {
        final String name;
        final String mime;
        final String data;

        SharedFile(String name, String mime, String data) {
            this.name = name;
            this.mime = mime;
            this.data = data;
        }
    }

    private static final List<SharedFile> pendingFiles = new ArrayList<>();
    private static String pendingText = null;
    private static ShareReceiverPlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    private static String fileName(Context context, Uri uri, String fallback) {
        try (Cursor cursor = context.getContentResolver().query(uri, null, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (index >= 0) {
                    String name = cursor.getString(index);
                    if (name != null && !name.isEmpty()) return name;
                }
            }
        } catch (Exception ignored) {
        }
        String last = uri.getLastPathSegment();
        return last == null || last.isEmpty() ? fallback : last;
    }

    private static SharedFile readFile(Context context, Uri uri) {
        try (InputStream input = context.getContentResolver().openInputStream(uri)) {
            if (input == null) return null;
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[64 * 1024];
            int read;
            int total = 0;
            while ((read = input.read(chunk)) != -1) {
                total += read;
                if (total > MAX_FILE) return null;
                buffer.write(chunk, 0, read);
            }
            String mime = context.getContentResolver().getType(uri);
            if (mime == null || mime.isEmpty()) mime = "application/octet-stream";
            String name = fileName(context, uri, "shared-file");
            return new SharedFile(name, mime, Base64.encodeToString(buffer.toByteArray(), Base64.NO_WRAP));
        } catch (Exception error) {
            return null;
        }
    }

    public static void captureIntent(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            return;
        }
        synchronized (pendingFiles) {
            pendingFiles.clear();
            CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            pendingText = text == null ? null : text.toString();
            List<Uri> uris = new ArrayList<>();
            if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
                ArrayList<Uri> streams = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (streams != null) uris.addAll(streams);
            } else {
                Uri stream = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (stream != null) uris.add(stream);
            }
            if (uris.isEmpty() && intent.getClipData() != null) {
                for (int index = 0; index < intent.getClipData().getItemCount(); index++) {
                    Uri uri = intent.getClipData().getItemAt(index).getUri();
                    if (uri != null) uris.add(uri);
                }
            }
            for (Uri uri : uris) {
                if (pendingFiles.size() >= MAX_FILES) break;
                SharedFile file = readFile(context, uri);
                if (file != null) pendingFiles.add(file);
            }
            if ((pendingText == null || pendingText.trim().isEmpty()) && pendingFiles.isEmpty()) {
                return;
            }
        }
    }

    private synchronized JSObject payload() {
        JSObject result = new JSObject();
        result.put("text", pendingText == null ? "" : pendingText);
        JSArray files = new JSArray();
        for (SharedFile file : pendingFiles) {
            JSObject item = new JSObject();
            item.put("name", file.name);
            item.put("mime", file.mime);
            item.put("data", file.data);
            files.put(item);
        }
        result.put("files", files);
        pendingText = null;
        pendingFiles.clear();
        return result;
    }

    @PluginMethod
    public void getPending(PluginCall call) {
        call.resolve(payload());
    }
}
