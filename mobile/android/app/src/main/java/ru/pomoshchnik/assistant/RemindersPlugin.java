package ru.pomoshchnik.assistant;

import android.Manifest;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;

@CapacitorPlugin(
        name = "Reminders",
        permissions = {
                @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
        }
)
public class RemindersPlugin extends Plugin {
    private static final String PREFS = "assistant_reminders";

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private PendingIntent pendingIntent(String id, String title, String body) {
        Intent intent = new Intent(getContext(), ReminderReceiver.class);
        intent.putExtra("id", id);
        intent.putExtra("title", title);
        intent.putExtra("body", body);
        return PendingIntent.getBroadcast(
                getContext(),
                id.hashCode(),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private void scheduleInternal(PluginCall call) {
        try {
            String id = call.getString("id", "");
            if (id == null || id.isEmpty()) id = "r" + System.currentTimeMillis();
            String title = call.getString("title", "Reminder");
            String body = call.getString("body", "");
            Double atValue = call.getDouble("at", 0.0);
            long at = atValue == null ? 0L : atValue.longValue();
            if (at <= 0) {
                call.reject("Reminder time is missing");
                return;
            }
            AlarmManager manager = (AlarmManager) getContext().getSystemService(Context.ALARM_SERVICE);
            if (manager == null) {
                call.reject("AlarmManager is unavailable");
                return;
            }
            PendingIntent pending = pendingIntent(id, title, body);
            if (Build.VERSION.SDK_INT >= 23) {
                manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending);
            } else {
                manager.set(AlarmManager.RTC_WAKEUP, at, pending);
            }
            JSONObject record = new JSONObject();
            record.put("id", id);
            record.put("title", title);
            record.put("body", body == null ? "" : body);
            record.put("at", at);
            prefs().edit().putString(id, record.toString()).apply();
            JSObject result = new JSObject();
            result.put("ok", true);
            result.put("id", id);
            result.put("at", at);
            call.resolve(result);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot schedule reminder" : error.getMessage());
        }
    }

    @PluginMethod
    public void schedule(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33
                && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "notificationsCallback");
            return;
        }
        scheduleInternal(call);
    }

    @PermissionCallback
    private void notificationsCallback(PluginCall call) {
        scheduleInternal(call);
    }

    @PluginMethod
    public void list(PluginCall call) {
        try {
            List<JSONObject> items = new ArrayList<>();
            for (String key : prefs().getAll().keySet()) {
                String raw = prefs().getString(key, null);
                if (raw == null) continue;
                try {
                    items.add(new JSONObject(raw));
                } catch (Exception ignored) {
                }
            }
            Collections.sort(items, Comparator.comparingLong(item -> item.optLong("at", 0)));
            JSArray array = new JSArray();
            for (JSONObject item : items) array.put(item);
            JSObject result = new JSObject();
            result.put("reminders", array);
            call.resolve(result);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot read reminders" : error.getMessage());
        }
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        try {
            String id = call.getString("id", "");
            if (id == null || id.isEmpty()) {
                call.reject("Reminder id is missing");
                return;
            }
            JSONObject record = null;
            String raw = prefs().getString(id, null);
            if (raw != null) record = new JSONObject(raw);
            String title = record == null ? "" : record.optString("title", "");
            String body = record == null ? "" : record.optString("body", "");
            AlarmManager manager = (AlarmManager) getContext().getSystemService(Context.ALARM_SERVICE);
            if (manager != null) {
                manager.cancel(pendingIntent(id, title, body));
            }
            prefs().edit().remove(id).apply();
            call.resolve(new JSObject().put("ok", true));
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot cancel reminder" : error.getMessage());
        }
    }
}
