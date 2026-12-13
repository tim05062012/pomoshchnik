package ru.pomoshchnik.assistant;

import android.Manifest;
import android.content.Intent;
import android.os.Build;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
        name = "BackgroundSync",
        permissions = {
                @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
        }
)
public class BackgroundSyncPlugin extends Plugin {
    private void startService(PluginCall call) {
        Intent intent = new Intent(getContext(), SyncService.class);
        ContextCompat.startForegroundService(getContext(), intent);
        call.resolve(new JSObject().put("running", true));
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33
                && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "notificationCallback");
            return;
        }
        startService(call);
    }

    @PermissionCallback
    private void notificationCallback(PluginCall call) {
        startService(call);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getContext().stopService(new Intent(getContext(), SyncService.class));
        call.resolve(new JSObject().put("running", false));
    }
}
