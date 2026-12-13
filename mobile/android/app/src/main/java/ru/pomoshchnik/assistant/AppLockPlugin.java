package ru.pomoshchnik.assistant;

import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "AppLock")
public class AppLockPlugin extends Plugin {
    private KeyguardManager keyguard() {
        return (KeyguardManager) getContext().getSystemService(Context.KEYGUARD_SERVICE);
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        KeyguardManager manager = keyguard();
        boolean available = manager != null && manager.isDeviceSecure();
        call.resolve(new JSObject().put("available", available));
    }

    @PluginMethod
    public void unlock(PluginCall call) {
        KeyguardManager manager = keyguard();
        if (manager == null || !manager.isDeviceSecure()) {
            call.resolve(new JSObject().put("unlocked", true).put("available", false));
            return;
        }
        Intent intent = manager.createConfirmDeviceCredentialIntent(
                "Assistant",
                "Разблокируйте Assistant");
        if (intent == null) {
            call.resolve(new JSObject().put("unlocked", true).put("available", false));
            return;
        }
        if (Build.VERSION.SDK_INT >= 21) {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        }
        startActivityForResult(call, intent, "unlockResult");
    }

    @ActivityCallback
    private void unlockResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() == android.app.Activity.RESULT_OK) {
            call.resolve(new JSObject().put("unlocked", true));
        } else {
            call.resolve(new JSObject().put("unlocked", false));
        }
    }
}
