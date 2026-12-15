package ru.pomoshchnik.assistant;

import android.service.notification.NotificationListenerService;

/**
 * Keeps a connection to the Android notification listener so the agent can
 * read the user's current notifications when they ask for a summary.
 */
public class AssistantNotificationListener extends NotificationListenerService {
    private static volatile AssistantNotificationListener instance;

    public static AssistantNotificationListener getInstance() {
        return instance;
    }

    public static boolean isRunning() {
        return instance != null;
    }

    @Override
    public void onListenerConnected() {
        super.onListenerConnected();
        instance = this;
    }

    @Override
    public void onListenerDisconnected() {
        if (instance == this) instance = null;
        super.onListenerDisconnected();
    }

    @Override
    public void onDestroy() {
        if (instance == this) instance = null;
        super.onDestroy();
    }
}
