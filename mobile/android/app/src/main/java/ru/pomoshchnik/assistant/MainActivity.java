package ru.pomoshchnik.assistant;

import android.content.Intent;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(StreamHttpPlugin.class);
        registerPlugin(AppUpdaterPlugin.class);
        registerPlugin(VoiceRecorderPlugin.class);
        registerPlugin(TtsPlugin.class);
        registerPlugin(ShareReceiverPlugin.class);
        registerPlugin(FileSaverPlugin.class);
        registerPlugin(AppLockPlugin.class);
        registerPlugin(BackgroundSyncPlugin.class);
        registerPlugin(PhoneControlPlugin.class);
        registerPlugin(LocalSpeechPlugin.class);
        registerPlugin(DownloadsPlugin.class);
        registerPlugin(RemindersPlugin.class);
        super.onCreate(savedInstanceState);
        ShareReceiverPlugin.captureIntent(this, getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        ShareReceiverPlugin.captureIntent(this, intent);
    }
}
