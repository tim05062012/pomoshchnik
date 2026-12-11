package ru.pomoshchnik.assistant;

import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.pdf.PdfDocument;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

@CapacitorPlugin(name = "FileSaver")
public class FileSaverPlugin extends Plugin {
    private static final int PAGE_WIDTH = 595;
    private static final int PAGE_HEIGHT = 842;
    private static final int MARGIN = 42;
    private static final int LINE = 16;

    private File writeCache(String name, byte[] data) throws Exception {
        File file = new File(getContext().getCacheDir(), name);
        try (FileOutputStream output = new FileOutputStream(file)) {
            output.write(data);
        }
        return file;
    }

    private Uri saveToDownloads(String name, String mime, byte[] data) throws Exception {
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, name);
            values.put(MediaStore.Downloads.MIME_TYPE, mime);
            values.put(MediaStore.Downloads.IS_PENDING, 1);
            Uri uri = getContext().getContentResolver()
                    .insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) throw new Exception("Cannot create file in Downloads");
            try (OutputStream output = getContext().getContentResolver().openOutputStream(uri)) {
                if (output == null) throw new Exception("Cannot open Downloads file");
                output.write(data);
            }
            values.clear();
            values.put(MediaStore.Downloads.IS_PENDING, 0);
            getContext().getContentResolver().update(uri, values, null, null);
            return uri;
        }
        File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
        if (!dir.exists()) dir.mkdirs();
        File file = new File(dir, name);
        try (FileOutputStream output = new FileOutputStream(file)) {
            output.write(data);
        }
        return Uri.fromFile(file);
    }

    private void shareFile(File file, String mime) {
        Uri uri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                file);
        Intent intent = new Intent(Intent.ACTION_SEND);
        intent.setType(mime);
        intent.putExtra(Intent.EXTRA_STREAM, uri);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        Intent chooser = Intent.createChooser(intent, "Assistant");
        chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(chooser);
    }

    @PluginMethod
    public void save(PluginCall call) {
        String name = call.getString("name");
        String mime = call.getString("mime");
        String base64 = call.getString("base64");
        if (name == null || base64 == null) {
            call.reject("File data is missing");
            return;
        }
        try {
            byte[] data = Base64.decode(base64, Base64.DEFAULT);
            Uri uri = saveToDownloads(name, mime == null ? "application/octet-stream" : mime, data);
            call.resolve(new JSObject().put("uri", uri.toString()));
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot save file" : error.getMessage());
        }
    }

    @PluginMethod
    public void share(PluginCall call) {
        String name = call.getString("name");
        String mime = call.getString("mime");
        String base64 = call.getString("base64");
        if (name == null || base64 == null) {
            call.reject("File data is missing");
            return;
        }
        try {
            byte[] data = Base64.decode(base64, Base64.DEFAULT);
            File file = writeCache(name, data);
            shareFile(file, mime == null ? "application/octet-stream" : mime);
            call.resolve(new JSObject().put("path", file.getAbsolutePath()));
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot share file" : error.getMessage());
        }
    }

    private byte[] buildPdf(String title, String text) {
        PdfDocument document = new PdfDocument();
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setTextSize(12);
        paint.setColor(0xFF222222);
        Paint titlePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        titlePaint.setTextSize(18);
        titlePaint.setFakeBoldText(true);
        titlePaint.setColor(0xFF111111);
        int pageNumber = 1;
        int y = MARGIN;
        PdfDocument.Page page = document.startPage(
                new PdfDocument.PageInfo.Builder(PAGE_WIDTH, PAGE_HEIGHT, pageNumber).create());
        Canvas canvas = page.getCanvas();
        if (title != null && !title.trim().isEmpty()) {
            canvas.drawText(title.trim(), MARGIN, y + 8, titlePaint);
            y += 34;
        }
        int maxWidth = PAGE_WIDTH - MARGIN * 2;
        String[] paragraphs = (text == null ? "" : text).replace("\r", "").split("\n", -1);
        List<String> lines = new ArrayList<>();
        for (String paragraph : paragraphs) {
            if (paragraph.isEmpty()) {
                lines.add("");
                continue;
            }
            String[] words = paragraph.split(" ");
            StringBuilder current = new StringBuilder();
            for (String word : words) {
                String candidate = current.length() == 0 ? word : current + " " + word;
                if (paint.measureText(candidate) > maxWidth && current.length() > 0) {
                    lines.add(current.toString());
                    current = new StringBuilder(word);
                } else {
                    current = new StringBuilder(candidate);
                }
            }
            if (current.length() > 0) lines.add(current.toString());
        }
        for (String line : lines) {
            if (y > PAGE_HEIGHT - MARGIN) {
                document.finishPage(page);
                pageNumber++;
                page = document.startPage(
                        new PdfDocument.PageInfo.Builder(PAGE_WIDTH, PAGE_HEIGHT, pageNumber).create());
                canvas = page.getCanvas();
                y = MARGIN;
            }
            canvas.drawText(line, MARGIN, y, paint);
            y += LINE;
        }
        document.finishPage(page);
        try {
            File file = new File(getContext().getCacheDir(), "assistant.pdf");
            try (FileOutputStream output = new FileOutputStream(file)) {
                document.writeTo(output);
            }
            java.io.ByteArrayOutputStream buffer = new java.io.ByteArrayOutputStream();
            try (java.io.FileInputStream input = new java.io.FileInputStream(file)) {
                byte[] chunk = new byte[8192];
                int read;
                while ((read = input.read(chunk)) != -1) buffer.write(chunk, 0, read);
            }
            return buffer.toByteArray();
        } catch (Exception error) {
            return new byte[0];
        } finally {
            document.close();
        }
    }

    @PluginMethod
    public void createPdf(PluginCall call) {
        String name = call.getString("name", "assistant.pdf");
        String title = call.getString("title", "");
        String text = call.getString("text", "");
        String action = call.getString("action", "share");
        try {
            byte[] data = buildPdf(title, text);
            if (data.length == 0) {
                call.reject("Cannot build PDF");
                return;
            }
            if ("save".equals(action)) {
                Uri uri = saveToDownloads(name, "application/pdf", data);
                call.resolve(new JSObject().put("uri", uri.toString()));
            } else {
                File file = writeCache(name, data);
                shareFile(file, "application/pdf");
                call.resolve(new JSObject().put("path", file.getAbsolutePath()));
            }
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot create PDF" : error.getMessage());
        }
    }
}
