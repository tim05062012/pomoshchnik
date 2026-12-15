package ru.pomoshchnik.assistant;

import android.content.ComponentName;
import android.content.Intent;
import android.provider.Settings;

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
}
