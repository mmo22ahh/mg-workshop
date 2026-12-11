package com.almotakhassesoon.demo;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

public final class WorkshopNotifyHelper {
    public static final String PREFS = "workshop_sync";
    public static final String CH_ALERT = "motakhasses_sales_v2";
    public static final String CH_SYNC = "motakhasses_bg_sync";
    public static final int SYNC_NOTIF_ID = 41001;
    private static final int MAX_STORED_IDS = 450;

    private WorkshopNotifyHelper() {}

    public static boolean hasNotifyPerm(Context ctx) {
        if (Build.VERSION.SDK_INT < 33) return true;
        return ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
    }

    public static Uri soundUri(Context ctx) {
        return Uri.parse("android.resource://" + ctx.getPackageName() + "/" + R.raw.chaching);
    }

    public static void ensureChannels(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();

        NotificationChannel alertCh = new NotificationChannel(
                CH_ALERT,
                "فواتير المتخصص",
                NotificationManager.IMPORTANCE_HIGH
        );
        alertCh.setDescription("إشعارات إتمام الفواتير والمدفوعات فوق التطبيقات والشاشة مقفولة");
        alertCh.enableVibration(true);
        alertCh.setVibrationPattern(new long[]{0, 220, 100, 220});
        alertCh.enableLights(true);
        alertCh.setLightColor(0xFFC8101C);
        alertCh.setShowBadge(true);
        alertCh.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        alertCh.setSound(soundUri(ctx), attrs);
        nm.createNotificationChannel(alertCh);

        NotificationChannel syncCh = new NotificationChannel(
                CH_SYNC,
                "اتصال الورشة بالخلفية",
                NotificationManager.IMPORTANCE_LOW
        );
        syncCh.setDescription("إبقاء استقبال إشعارات الفواتير شغالاً عند غلق الشاشة");
        syncCh.setShowBadge(false);
        syncCh.enableLights(false);
        syncCh.enableVibration(false);
        syncCh.setSound(null, null);
        syncCh.setLockscreenVisibility(Notification.VISIBILITY_SECRET);
        nm.createNotificationChannel(syncCh);
    }

    public static PendingIntent openAppIntent(Context ctx) {
        Intent intent = new Intent(ctx, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
                : PendingIntent.FLAG_UPDATE_CURRENT;
        return PendingIntent.getActivity(ctx, 101, intent, flags);
    }

    public static Notification buildSyncNotification(Context ctx, String shop) {
        ensureChannels(ctx);
        String name = (shop == null || shop.trim().isEmpty()) ? "المتخصص" : shop.trim();
        return new NotificationCompat.Builder(ctx, CH_SYNC)
                .setSmallIcon(R.drawable.ic_stat_notify)
                .setColor(0xFFC8101C)
                .setContentTitle(name)
                .setContentText("متصل — جاهز لاستقبال إشعارات الفواتير")
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setCategory(NotificationCompat.CATEGORY_SERVICE)
                .setVisibility(NotificationCompat.VISIBILITY_SECRET)
                .setOngoing(true)
                .setSilent(true)
                .setShowWhen(false)
                .setContentIntent(openAppIntent(ctx))
                .build();
    }

    public static synchronized boolean showAlert(Context ctx, String title, String body, String claimKey) {
        if (!hasNotifyPerm(ctx)) return false;
        if (claimKey != null && !claimKey.isEmpty() && !tryClaimKey(ctx, claimKey)) {
            return false;
        }
        ensureChannels(ctx);
        wakeScreenBriefly(ctx);

        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return false;

        String safeTitle = (title == null || title.isEmpty()) ? "المتخصص" : title;
        String safeBody = body == null ? "" : body;

        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CH_ALERT)
                .setSmallIcon(R.drawable.ic_stat_notify)
                .setColor(0xFFC8101C)
                .setContentTitle(safeTitle)
                .setContentText(safeBody)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(safeBody))
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setDefaults(NotificationCompat.DEFAULT_VIBRATE | NotificationCompat.DEFAULT_LIGHTS)
                .setSound(soundUri(ctx))
                .setAutoCancel(true)
                .setContentIntent(openAppIntent(ctx));

        int notifId = (int) (System.currentTimeMillis() & 0x7fffffff);
        nm.notify(notifId, b.build());
        return true;
    }

    @SuppressWarnings("deprecation")
    private static void wakeScreenBriefly(Context ctx) {
        try {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            if (pm != null && !pm.isInteractive()) {
                PowerManager.WakeLock wl = pm.newWakeLock(
                        PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP,
                        "motakhasses:alertWake"
                );
                wl.setReferenceCounted(false);
                wl.acquire(4000L);
            }
        } catch (Throwable ignored) {}
    }

    public static synchronized Set<String> loadIdSet(Context ctx, String key) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String raw = p.getString(key, "");
        Set<String> set = new LinkedHashSet<>();
        if (raw != null && !raw.isEmpty()) {
            for (String line : raw.split("\n")) {
                String t = line.trim();
                if (!t.isEmpty()) set.add(t);
            }
        }
        return set;
    }

    public static synchronized void saveIdSet(Context ctx, String key, Set<String> set) {
        List<String> list = new ArrayList<>(set);
        if (list.size() > MAX_STORED_IDS) {
            list = list.subList(list.size() - MAX_STORED_IDS, list.size());
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < list.size(); i++) {
            if (i > 0) sb.append('\n');
            sb.append(list.get(i));
        }
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit()
                .putString(key, sb.toString())
                .apply();
    }

    public static synchronized void mergeKnownIds(Context ctx, List<String> ids, boolean markSeeded) {
        Set<String> set = loadIdSet(ctx, "known_ids");
        if (ids != null) {
            for (String id : ids) {
                if (id != null && !id.trim().isEmpty()) {
                    set.add(id.trim());
                }
            }
        }
        saveIdSet(ctx, "known_ids", set);
        if (markSeeded) {
            ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                    .edit()
                    .putBoolean("seeded", true)
                    .apply();
        }
    }

    public static synchronized boolean tryClaimKey(Context ctx, String claimKey) {
        Set<String> claimed = loadIdSet(ctx, "claimed_ids");
        if (claimed.contains(claimKey)) return false;
        claimed.add(claimKey);
        saveIdSet(ctx, "claimed_ids", claimed);
        return true;
    }
}
