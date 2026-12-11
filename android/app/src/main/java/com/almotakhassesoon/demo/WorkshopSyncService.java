package com.almotakhassesoon.demo;

import android.app.Notification;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

public class WorkshopSyncService extends Service {
    public static volatile boolean isServiceRunning = false;
    private volatile boolean running = false;
    private Thread worker = null;
    private PowerManager.WakeLock cpuLock = null;

    @Override
    public void onCreate() {
        super.onCreate();
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                cpuLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "motakhasses:syncCpu");
                cpuLock.setReferenceCounted(false);
                cpuLock.acquire();
            }
        } catch (Throwable ignored) {}
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        SharedPreferences prefs = getSharedPreferences(WorkshopNotifyHelper.PREFS, MODE_PRIVATE);
        String apiBase = prefs.getString("apiBase", "");
        String shop = prefs.getString("shop", "المتخصص");
        Notification syncNotif = WorkshopNotifyHelper.buildSyncNotification(this, shop);

        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(
                    WorkshopNotifyHelper.SYNC_NOTIF_ID,
                    syncNotif,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING
            );
        } else {
            startForeground(WorkshopNotifyHelper.SYNC_NOTIF_ID, syncNotif);
        }

        if (apiBase == null || apiBase.trim().isEmpty()) {
            stopSelf();
            return START_NOT_STICKY;
        }

        if (!running) {
            running = true;
            isServiceRunning = true;
            worker = new Thread(this::pollLoop, "WorkshopSyncLoop");
            worker.start();
        }
        return START_STICKY;
    }

    private void pollLoop() {
        while (running) {
            try {
                pollOnce();
            } catch (Throwable ignored) {}
            try {
                Thread.sleep(4000L);
            } catch (InterruptedException ie) {
                break;
            }
        }
    }

    private void pollOnce() {
        SharedPreferences prefs = getSharedPreferences(WorkshopNotifyHelper.PREFS, MODE_PRIVATE);
        String apiBase = prefs.getString("apiBase", "");
        if (apiBase == null || apiBase.trim().isEmpty()) return;

        String pin = prefs.getString("pin", "");
        long rev = prefs.getLong("rev", -1L);
        String shop = prefs.getString("shop", "المتخصص");

        HttpURLConnection conn = null;
        try {
            String endpoint = apiBase.replaceAll("/+$", "") + "/api/state?rev=" + rev;
            URL url = new URL(endpoint);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(8000);
            conn.setRequestProperty("Accept", "application/json");
            if (pin != null && !pin.isEmpty()) {
                conn.setRequestProperty("x-pin", pin);
            }

            int code = conn.getResponseCode();
            if (code != 200) return;

            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = br.readLine()) != null) sb.append(line);
            }

            JSONObject resp = new JSONObject(sb.toString());
            if (resp.optBoolean("same", false)) return;

            long nextRev = resp.optLong("rev", rev);
            JSONObject state = resp.optJSONObject("state");
            if (state == null) return;

            JSONObject setObj = state.optJSONObject("set");
            if (setObj != null && !setObj.optString("shop", "").isEmpty()) {
                shop = setObj.optString("shop", shop);
            }

            JSONArray invs = state.optJSONArray("invs");
            if (invs != null) {
                boolean seeded = prefs.getBoolean("seeded", false);
                Set<String> known = WorkshopNotifyHelper.loadIdSet(this, "known_ids");

                if (!seeded) {
                    List<String> initIds = new ArrayList<>();
                    for (int i = 0; i < invs.length(); i++) {
                        JSONObject inv = invs.optJSONObject(i);
                        if (inv != null && !inv.optString("id", "").isEmpty()) {
                            initIds.add(inv.optString("id"));
                        }
                    }
                    WorkshopNotifyHelper.mergeKnownIds(this, initIds, true);
                } else {
                    List<JSONObject> newInvs = new ArrayList<>();
                    List<String> addIds = new ArrayList<>();
                    for (int i = 0; i < invs.length(); i++) {
                        JSONObject inv = invs.optJSONObject(i);
                        if (inv == null) continue;
                        String id = inv.optString("id", "");
                        if (id.isEmpty() || known.contains(id)) continue;
                        addIds.add(id);
                        newInvs.add(inv);
                    }
                    if (!addIds.isEmpty()) {
                        WorkshopNotifyHelper.mergeKnownIds(this, addIds, true);
                        for (int k = newInvs.size() - 1; k >= 0; k--) {
                            notifyForInvoice(shop, newInvs.get(k));
                        }
                    }
                }
            }

            prefs.edit().putLong("rev", nextRev).putString("shop", shop).apply();
        } catch (Throwable ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private void notifyForInvoice(String shop, JSONObject inv) {
        String id = inv.optString("id", "");
        long no = inv.optLong("no", 0L);
        String invNo = no > 0 ? ("#" + no) : "مؤقت";

        double total = inv.optDouble("total", 0.0);
        double retSum = 0.0;
        JSONArray rets = inv.optJSONArray("returns");
        if (rets != null) {
            for (int r = 0; r < rets.length(); r++) {
                JSONObject ro = rets.optJSONObject(r);
                if (ro != null) retSum += ro.optDouble("total", 0.0);
            }
        }
        double net = Math.max(0.0, total - retSum);
        double paid = inv.optDouble("paid", 0.0);
        String method = inv.optString("method", "كاش");
        JSONArray lines = inv.optJSONArray("lines");
        int itemsCnt = lines != null ? lines.length() : 0;

        JSONObject c = inv.optJSONObject("c");
        String cust = (c != null && !c.optString("name", "").trim().isEmpty()) ? c.optString("name").trim() : "عميل";
        String car = c != null ? (c.optString("car", "") + " " + c.optString("plate", "")).trim() : "";

        String netStr = fmtNum(net);
        String paidStr = fmtNum(paid);
        String payLbl = paid >= net
                ? ("مدفوعة (" + method + ")")
                : (paid > 0 ? ("مدفوع " + paidStr + " من " + netStr + " ج.م") : ("آجل (" + netStr + " ج.م)"));

        String title = shop + " — فاتورة " + invNo + " (" + netStr + " ج.م)";
        String body = "فاتورة جديدة " + invNo + " بمبلغ " + netStr + " ج.م"
                + (itemsCnt > 0 ? " (" + itemsCnt + " بند)" : "")
                + " — " + cust + (car.isEmpty() ? "" : " • " + car) + " — " + payLbl;

        WorkshopNotifyHelper.showAlert(this, title, body, id);
    }

    private static String fmtNum(double v) {
        DecimalFormatSymbols sym = DecimalFormatSymbols.getInstance(Locale.US);
        DecimalFormat df = new DecimalFormat("#,##0.##", sym);
        return df.format(v);
    }

    @Override
    public void onDestroy() {
        running = false;
        isServiceRunning = false;
        if (worker != null) worker.interrupt();
        try {
            if (cpuLock != null && cpuLock.isHeld()) cpuLock.release();
        } catch (Throwable ignored) {}
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
