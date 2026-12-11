package com.almotakhassesoon.demo;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.Settings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.activity.EdgeToEdge;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends BridgeActivity {
    public static volatile boolean isAppForeground = false;

    @CapacitorPlugin(name = "WorkshopNotify")
    public static class WorkshopNotifyPlugin extends Plugin {
        public static PluginCall pendingCameraCall = null;

        private boolean isIgnoringBattery(Context ctx) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
            try {
                PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
                return pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
            } catch (Throwable ignored) {
                return true;
            }
        }

        private void ensureStarted(Context ctx, String apiBase) {
            try {
                Intent svc = new Intent(ctx, WorkshopSyncService.class);
                if (apiBase == null || apiBase.trim().isEmpty()) {
                    ctx.stopService(svc);
                } else {
                    ContextCompat.startForegroundService(ctx, svc);
                }
            } catch (Throwable ignored) {}
        }

        @PluginMethod
        public void reqCameraPerm(PluginCall call) {
            Context ctx = getContext();
            boolean granted = ContextCompat.checkSelfPermission(ctx, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
            if (granted || getActivity() == null) {
                JSObject ret = new JSObject();
                ret.put("granted", granted);
                call.resolve(ret);
                return;
            }
            if (pendingCameraCall != null) {
                try { pendingCameraCall.reject("replaced"); } catch (Throwable ignored) {}
            }
            pendingCameraCall = call;
            ActivityCompat.requestPermissions(getActivity(), new String[]{Manifest.permission.CAMERA}, 9012);
        }

        @PluginMethod
        public void openAppSettings(PluginCall call) {
            Context ctx = getContext();
            if (getActivity() != null) {
                try {
                    Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    i.setData(Uri.fromParts("package", ctx.getPackageName(), null));
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getActivity().startActivity(i);
                } catch (Throwable ignored) {}
            }
            call.resolve();
        }

        @PluginMethod
        public void reqPerm(PluginCall call) {
            Context ctx = getContext();
            if (Build.VERSION.SDK_INT >= 33 && !WorkshopNotifyHelper.hasNotifyPerm(ctx) && getActivity() != null) {
                ActivityCompat.requestPermissions(getActivity(), new String[]{Manifest.permission.POST_NOTIFICATIONS}, 9011);
            }
            JSObject ret = new JSObject();
            ret.put("granted", WorkshopNotifyHelper.hasNotifyPerm(ctx));
            ret.put("ignoringBattery", isIgnoringBattery(ctx));
            call.resolve(ret);
        }

        @PluginMethod
        public void getStatus(PluginCall call) {
            Context ctx = getContext();
            SharedPreferences prefs = ctx.getSharedPreferences(WorkshopNotifyHelper.PREFS, Context.MODE_PRIVATE);
            JSObject ret = new JSObject();
            ret.put("granted", WorkshopNotifyHelper.hasNotifyPerm(ctx));
            ret.put("ignoringBattery", isIgnoringBattery(ctx));
            ret.put("running", WorkshopSyncService.isServiceRunning);
            ret.put("apiBase", prefs.getString("apiBase", ""));
            call.resolve(ret);
        }

        @PluginMethod
        public void openNotifSettings(PluginCall call) {
            Context ctx = getContext();
            if (getActivity() != null) {
                try {
                    Intent i = new Intent();
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        i.setAction(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                        i.putExtra(Settings.EXTRA_APP_PACKAGE, ctx.getPackageName());
                    } else {
                        i.setAction("android.settings.APP_NOTIFICATION_SETTINGS");
                        i.putExtra("app_package", ctx.getPackageName());
                        i.putExtra("app_uid", ctx.getApplicationInfo().uid);
                    }
                    getActivity().startActivity(i);
                } catch (Throwable ignored) {}
            }
            call.resolve();
        }

        @SuppressLint("BatteryLife")
        @PluginMethod
        public void reqBatteryOpt(PluginCall call) {
            Context ctx = getContext();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !isIgnoringBattery(ctx) && getActivity() != null) {
                try {
                    Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                    i.setData(Uri.parse("package:" + ctx.getPackageName()));
                    getActivity().startActivity(i);
                } catch (Throwable e) {
                    try {
                        getActivity().startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
                    } catch (Throwable ignored) {}
                }
            }
            call.resolve();
        }

        @PluginMethod
        public void syncState(PluginCall call) {
            Context ctx = getContext();
            String apiBase = call.getString("apiBase", "");
            String pin = call.getString("pin", "");
            String shop = call.getString("shop", "المتخصص");
            long rev = call.getInt("rev", -1);
            JSArray arr = call.getArray("knownIds");

            SharedPreferences prefs = ctx.getSharedPreferences(WorkshopNotifyHelper.PREFS, Context.MODE_PRIVATE);
            SharedPreferences.Editor ed = prefs.edit()
                    .putString("apiBase", apiBase != null ? apiBase.trim() : "")
                    .putString("pin", pin != null ? pin : "")
                    .putString("shop", shop != null ? shop : "المتخصص");
            if (rev >= 0) ed.putLong("rev", rev);
            ed.apply();

            if (arr != null) {
                List<String> ids = new ArrayList<>();
                for (int i = 0; i < arr.length(); i++) {
                    String s = arr.optString(i, "");
                    if (!s.isEmpty()) ids.add(s);
                }
                WorkshopNotifyHelper.mergeKnownIds(ctx, ids, true);
            }

            ensureStarted(ctx, apiBase);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        }

        @PluginMethod
        public void stopSync(PluginCall call) {
            Context ctx = getContext();
            ctx.getSharedPreferences(WorkshopNotifyHelper.PREFS, Context.MODE_PRIVATE)
                    .edit()
                    .putString("apiBase", "")
                    .apply();
            ensureStarted(ctx, "");
            call.resolve();
        }

        @PluginMethod
        public void show(PluginCall call) {
            Context ctx = getContext();
            String title = call.getString("title", "المتخصص");
            String body = call.getString("body", "");
            String claimKey = call.getString("claimKey", "");
            if (Build.VERSION.SDK_INT >= 33 && !WorkshopNotifyHelper.hasNotifyPerm(ctx) && getActivity() != null) {
                ActivityCompat.requestPermissions(getActivity(), new String[]{Manifest.permission.POST_NOTIFICATIONS}, 9011);
            }
            boolean shown = WorkshopNotifyHelper.showAlert(ctx, title, body, claimKey);
            JSObject ret = new JSObject();
            ret.put("shown", shown);
            ret.put("denied", !WorkshopNotifyHelper.hasNotifyPerm(ctx));
            call.resolve(ret);
        }

        @PluginMethod
        public void openUrl(PluginCall call) {
            String raw = call.getString("url", "");
            if (raw == null || raw.trim().isEmpty()) {
                call.reject("empty_url");
                return;
            }
            try {
                Uri uri = Uri.parse(raw.trim());
                String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase() : "";
                if (!"https".equals(scheme) && !"http".equals(scheme) && !"whatsapp".equals(scheme) && !"tel".equals(scheme)) {
                    call.reject("unsupported_scheme");
                    return;
                }
                Intent intent = new Intent(Intent.ACTION_VIEW, uri);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                Context ctx = getActivity() != null ? getActivity() : getContext();
                ctx.startActivity(intent);
                JSObject ret = new JSObject();
                ret.put("ok", true);
                call.resolve(ret);
            } catch (Throwable err) {
                call.reject(err.getMessage() != null ? err.getMessage() : "open_url_failed");
            }
        }

        @PluginMethod
        public void shareBackup(PluginCall call) {
            String filename = call.getString("filename", "mg-workshop-backup.json");
            String content = call.getString("content", "");
            if (content == null || content.isEmpty()) {
                call.reject("empty_content");
                return;
            }
            try {
                Context ctx = getActivity() != null ? getActivity() : getContext();
                String safeName = filename.replaceAll("[\\\\/:*?\"<>|]+", "-");
                java.io.File outFile = new java.io.File(ctx.getCacheDir(), safeName);
                try (java.io.FileOutputStream fos = new java.io.FileOutputStream(outFile)) {
                    fos.write(content.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                }
                Uri contentUri = androidx.core.content.FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", outFile);
                Intent shareIntent = new Intent(Intent.ACTION_SEND);
                shareIntent.setType("application/json");
                shareIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
                shareIntent.putExtra(Intent.EXTRA_SUBJECT, safeName);
                shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                Intent chooser = Intent.createChooser(shareIntent, "حفظ أو إرسال ملف النسخة الاحتياطية");
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(chooser);
                JSObject ret = new JSObject();
                ret.put("ok", true);
                call.resolve(ret);
            } catch (Throwable err) {
                call.reject(err.getMessage() != null ? err.getMessage() : "share_backup_failed");
            }
        }

        private WebView activePrintWebView = null;

        @PluginMethod
        public void printHtml(PluginCall call) {
            final android.app.Activity act = getActivity();
            if (act == null) {
                call.reject("no_activity");
                return;
            }
            final String html = call.getString("html", "");
            final String title = call.getString("title", "فاتورة المتخصص");
            final String baseUrl = call.getString("baseUrl", "https://localhost/");
            if (html == null || html.isEmpty()) {
                call.reject("empty_html");
                return;
            }
            act.runOnUiThread(() -> {
                try {
                    WebView pw = new WebView(act);
                    pw.getSettings().setJavaScriptEnabled(false);
                    pw.getSettings().setAllowFileAccess(true);
                    pw.getSettings().setDomStorageEnabled(false);
                    activePrintWebView = pw;
                    pw.setWebViewClient(new WebViewClient() {
                        @Override
                        public void onPageFinished(WebView view, String url) {
                            try {
                                PrintManager pm = (PrintManager) act.getSystemService(Context.PRINT_SERVICE);
                                if (pm != null) {
                                    PrintDocumentAdapter adapter = view.createPrintDocumentAdapter(title);
                                    pm.print(title, adapter, new PrintAttributes.Builder().build());
                                }
                            } catch (Throwable ignored) {}
                        }
                    });
                    pw.loadDataWithBaseURL(baseUrl, html, "text/html", "UTF-8", null);
                    JSObject ret = new JSObject();
                    ret.put("ok", true);
                    call.resolve(ret);
                } catch (Throwable err) {
                    call.reject(err.getMessage() != null ? err.getMessage() : "print_error");
                }
            });
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(WorkshopNotifyPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        WorkshopNotifyHelper.ensureChannels(this);
        if (Build.VERSION.SDK_INT >= 33 && !WorkshopNotifyHelper.hasNotifyPerm(this)) {
            ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.POST_NOTIFICATIONS}, 9011);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == 9012 && WorkshopNotifyPlugin.pendingCameraCall != null) {
            PluginCall c = WorkshopNotifyPlugin.pendingCameraCall;
            WorkshopNotifyPlugin.pendingCameraCall = null;
            boolean ok = grantResults != null && grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            JSObject ret = new JSObject();
            ret.put("granted", ok);
            c.resolve(ret);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        isAppForeground = true;
        try {
            SharedPreferences prefs = getSharedPreferences(WorkshopNotifyHelper.PREFS, Context.MODE_PRIVATE);
            String apiBase = prefs.getString("apiBase", "");
            if (apiBase != null && !apiBase.trim().isEmpty()) {
                ContextCompat.startForegroundService(this, new Intent(this, WorkshopSyncService.class));
            }
        } catch (Throwable ignored) {}
    }

    @Override
    public void onPause() {
        isAppForeground = false;
        super.onPause();
    }
}
