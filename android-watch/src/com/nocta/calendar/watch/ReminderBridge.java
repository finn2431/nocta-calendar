package com.nocta.calendar.watch;

import android.app.AlarmManager;
import android.os.Build;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.Instant;
import java.util.HashSet;
import java.util.Set;

/** Receives the reminder schedule from the web app and arms Android alarms. */
public class ReminderBridge {
    private static final String PREFS = "nocta.alarms";
    private final Context context;

    public ReminderBridge(Context context) {
        this.context = context;
    }

    @JavascriptInterface
    public void sync(String json) {
        if (context instanceof android.app.Activity && Build.VERSION.SDK_INT >= 33) {
            android.app.Activity activity = (android.app.Activity) context;
            if (activity.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                    != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                activity.requestPermissions(
                        new String[] {android.Manifest.permission.POST_NOTIFICATIONS}, 8);
            }
        }

        AlarmManager manager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (manager == null) return;

        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        Set<String> previous = prefs.getStringSet("codes", new HashSet<>());
        for (String raw : previous) {
            try {
                int code = Integer.parseInt(raw);
                Intent intent = new Intent(context, ReminderReceiver.class);
                PendingIntent existing = PendingIntent.getBroadcast(
                        context,
                        code,
                        intent,
                        PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE);
                if (existing != null) {
                    manager.cancel(existing);
                    existing.cancel();
                }
            } catch (Exception ignored) {
            }
        }

        Set<String> codes = new HashSet<>();
        try {
            JSONArray items = new JSONArray(json);
            long now = System.currentTimeMillis();
            for (int index = 0; index < items.length(); index++) {
                JSONObject item = items.getJSONObject(index);
                String id = item.optString("id");
                String title = item.optString("title");
                String body = item.optString("body");
                String startRaw = item.optString("start");
                if (id.isEmpty() || startRaw.isEmpty()) continue;

                long start;
                try {
                    start = Instant.parse(startRaw).toEpochMilli();
                } catch (Exception error) {
                    continue;
                }

                JSONArray reminders = item.optJSONArray("reminders");
                if (reminders == null) continue;
                for (int offsetIndex = 0; offsetIndex < reminders.length(); offsetIndex++) {
                    int minutes = reminders.getInt(offsetIndex);
                    long triggerAt = start - minutes * 60_000L;
                    if (triggerAt <= now + 5_000L) continue;

                    int code = (id + ":" + minutes).hashCode();
                    Intent intent = new Intent(context, ReminderReceiver.class);
                    intent.putExtra("title", title);
                    intent.putExtra("body", body);
                    PendingIntent pending = PendingIntent.getBroadcast(
                            context,
                            code,
                            intent,
                            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                    manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending);
                    codes.add(String.valueOf(code));
                }
            }
        } catch (Exception ignored) {
        }

        prefs.edit().putStringSet("codes", codes).apply();
    }
}
