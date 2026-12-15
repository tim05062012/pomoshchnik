package ru.pomoshchnik.assistant;

import android.app.Notification;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.AlarmClock;
import android.provider.CalendarContract;
import android.provider.MediaStore;
import android.provider.Settings;
import android.service.notification.StatusBarNotification;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

@CapacitorPlugin(name = "PhoneControl")
public class PhoneControlPlugin extends Plugin {
    private AssistantAccessibilityService service() throws Exception {
        AssistantAccessibilityService current = AssistantAccessibilityService.getInstance();
        if (current == null) {
            throw new Exception(
                    "Phone control is off. Enable Assistant in Android Settings → Accessibility.");
        }
        return current;
    }

    private boolean serviceEnabledInSettings() {
        try {
            String enabled = Settings.Secure.getString(
                    getContext().getContentResolver(),
                    Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
            if (enabled == null) return false;
            ComponentName component = new ComponentName(
                    getContext(), AssistantAccessibilityService.class);
            return enabled.contains(component.flattenToString())
                    || enabled.contains(component.flattenToShortString());
        } catch (Exception ignored) {
            return false;
        }
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("supported", true);
        result.put("enabled", AssistantAccessibilityService.isRunning());
        result.put("listed", serviceEnabledInSettings());
        call.resolve(result);
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot open Accessibility settings" : error.getMessage());
        }
    }

    @PluginMethod
    public void snapshot(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                AssistantAccessibilityService current = service();
                int maxElements = call.getInt("maxElements", 220);
                int maxDepth = call.getInt("maxDepth", 8);
                JSONObject result = current.snapshot(maxElements, maxDepth);
                call.resolve(new JSObject(result.toString()));
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "Cannot read the screen" : error.getMessage());
            }
        });
    }

    @PluginMethod
    public void action(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                AssistantAccessibilityService current = service();
                String id = call.getString("id", "");
                String action = call.getString("action", "");
                String text = call.getString("text", "");
                JSONObject result = current.action(id, action, text);
                call.resolve(new JSObject(result.toString()));
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "Phone action failed" : error.getMessage());
            }
        });
    }

    @PluginMethod
    public void openApp(PluginCall call) {
        final String query = call.getString("query", "");
        getActivity().runOnUiThread(() -> {
            try {
                AssistantAccessibilityService current = service();
                JSONObject result = current.openApp(query);
                call.resolve(new JSObject(result.toString()));
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "Cannot open the app" : error.getMessage());
            }
        });
    }

    @PluginMethod
    public void currentApp(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                AssistantAccessibilityService current = service();
                call.resolve(new JSObject(current.currentApp().toString()));
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "Cannot detect the app" : error.getMessage());
            }
        });
    }

    private boolean notificationListenerEnabled() {
        try {
            String enabled = Settings.Secure.getString(
                    getContext().getContentResolver(),
                    "enabled_notification_listeners");
            if (enabled == null) return false;
            ComponentName component = new ComponentName(
                    getContext(), AssistantNotificationListener.class);
            return enabled.contains(component.flattenToString())
                    || enabled.contains(component.flattenToShortString());
        } catch (Exception ignored) {
            return false;
        }
    }

    @PluginMethod
    public void notificationStatus(PluginCall call) {
        JSObject result = new JSObject();
        result.put("enabled", AssistantNotificationListener.isRunning());
        result.put("listed", notificationListenerEnabled());
        call.resolve(result);
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot open notification access settings" : error.getMessage());
        }
    }

    @PluginMethod
    public void notifications(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                AssistantNotificationListener listener = AssistantNotificationListener.getInstance();
                if (listener == null) {
                    throw new Exception(
                            "Notification access is off. Enable Assistant in Android Settings → Notification access.");
                }
                StatusBarNotification[] active = listener.getActiveNotifications();
                JSArray items = new JSArray();
                int count = 0;
                if (active != null) {
                    for (StatusBarNotification sbn : active) {
                        if (count++ >= 80) break;
                        try {
                            Notification notification = sbn.getNotification();
                            Bundle extras = notification.extras;
                            String title = extras == null ? "" : charText(extras.getCharSequence(Notification.EXTRA_TITLE));
                            String text = extras == null ? "" : charText(extras.getCharSequence(Notification.EXTRA_TEXT));
                            if (text.isEmpty() && extras != null) {
                                text = charText(extras.getCharSequence(Notification.EXTRA_BIG_TEXT));
                            }
                            if (text.isEmpty() && extras != null) {
                                CharSequence[] lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);
                                if (lines != null) {
                                    StringBuilder builder = new StringBuilder();
                                    for (int index = 0; index < lines.length && index < 6; index++) {
                                        if (builder.length() > 0) builder.append("\n");
                                        builder.append(charText(lines[index]));
                                    }
                                    text = builder.toString();
                                }
                            }
                            if (title.isEmpty() && text.isEmpty()) continue;
                            String packageName = sbn.getPackageName();
                            String label = packageName;
                            try {
                                PackageManager manager = getContext().getPackageManager();
                                ApplicationInfo info = manager.getApplicationInfo(packageName, 0);
                                label = manager.getApplicationLabel(info).toString();
                            } catch (Exception ignored) {
                            }
                            JSONObject item = new JSONObject();
                            item.put("packageName", packageName);
                            item.put("app", label);
                            item.put("title", title);
                            item.put("text", text);
                            item.put("time", sbn.getPostTime());
                            item.put("ongoing", (notification.flags & Notification.FLAG_ONGOING_EVENT) != 0);
                            items.put(item);
                        } catch (Exception ignored) {
                        }
                    }
                }
                JSObject result = new JSObject();
                result.put("notifications", items);
                call.resolve(result);
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "Cannot read notifications" : error.getMessage());
            }
        });
    }

    private static String charText(CharSequence value) {
        return value == null ? "" : value.toString().trim();
    }

    @PluginMethod
    public void system(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                String action = call.getString("action", "");
                Intent intent;
                switch (action == null ? "" : action) {
                    case "set_alarm": {
                        int hour = call.getInt("hour", 9);
                        int minute = call.getInt("minute", 0);
                        String label = call.getString("label", "");
                        intent = new Intent(AlarmClock.ACTION_SET_ALARM);
                        intent.putExtra(AlarmClock.EXTRA_HOUR, Math.max(0, Math.min(23, hour)));
                        intent.putExtra(AlarmClock.EXTRA_MINUTES, Math.max(0, Math.min(59, minute)));
                        if (label != null && !label.isEmpty()) {
                            intent.putExtra(AlarmClock.EXTRA_MESSAGE, label);
                        }
                        intent.putExtra(AlarmClock.EXTRA_SKIP_UI, false);
                        break;
                    }
                    case "open_calendar": {
                        String title = call.getString("title", "Event");
                        Double beginValue = call.getDouble("beginMs", 0.0);
                        Double endValue = call.getDouble("endMs", 0.0);
                        String location = call.getString("location", "");
                        String notes = call.getString("notes", "");
                        intent = new Intent(Intent.ACTION_INSERT);
                        intent.setData(CalendarContract.Events.CONTENT_URI);
                        intent.putExtra(CalendarContract.Events.TITLE, title == null ? "" : title);
                        if (beginValue != null && beginValue > 0) {
                            intent.putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, beginValue.longValue());
                        }
                        if (endValue != null && endValue > 0) {
                            intent.putExtra(CalendarContract.EXTRA_EVENT_END_TIME, endValue.longValue());
                        }
                        if (location != null && !location.isEmpty()) {
                            intent.putExtra(CalendarContract.Events.EVENT_LOCATION, location);
                        }
                        if (notes != null && !notes.isEmpty()) {
                            intent.putExtra(CalendarContract.Events.DESCRIPTION, notes);
                        }
                        break;
                    }
                    case "dial": {
                        String number = call.getString("number", "");
                        if (number == null || number.isEmpty()) throw new Exception("Phone number is missing");
                        intent = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + Uri.encode(number)));
                        break;
                    }
                    case "compose_sms": {
                        String number = call.getString("number", "");
                        String text = call.getString("text", "");
                        intent = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + Uri.encode(number == null ? "" : number)));
                        intent.putExtra("sms_body", text == null ? "" : text);
                        break;
                    }
                    case "open_settings":
                        intent = new Intent(Settings.ACTION_SETTINGS);
                        break;
                    case "open_camera":
                        intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                        break;
                    default:
                        throw new Exception("Unknown system action: " + action);
                }
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
                call.resolve(new JSObject().put("ok", true).put("action", action));
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "System action failed" : error.getMessage());
            }
        });
    }
}
