package com.chidee.hstloader;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.AlertDialog;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Log;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/** Saves each session's log to /sdcard/HSTLoader and reports a crash on the next launch. */
final class CrashLog {
    private static final String TAG = "HSTLoader";
    private static final File FOLDER = new File("/sdcard/HSTLoader");
    private static final int KEEP = 10; // newest logs kept
    // what goes into the file: everything else is silenced by *:S
    private static final String[] FILTER = {
            "HSTLoader:V", "Unity:W", "AndroidRuntime:E", "DEBUG:V", "libc:F", "*:S"};
    // lines containing any of these are dropped (matched without caring about capitals)
    private static final String[] NOISE = {"isinterstitialready", "isrewardedvideoav"};

    static void start(Activity activity) {
        SharedPreferences saved = activity.getSharedPreferences("crashlog", Context.MODE_PRIVATE);
        String previous = saved.getString("log", null);
        ApplicationExitInfo crash = lastCrash(activity, saved);

        FOLDER.mkdirs();
        String name = new SimpleDateFormat("yyyy-MM-dd_HH-mm-ss", Locale.US).format(new Date()) + ".log";
        File log = new File(FOLDER, name);
        saved.edit().putString("log", log.getPath()).apply();

        new Thread(() -> {
            try {
                // the old lines are still in Android's buffer: add them before they are gone
                if (crash != null && previous != null) finish(new File(previous), crash);
                prune();
                // copies this app's log lines into the file while the game runs
                try (OutputStream out = new FileOutputStream(log, true)) {
                    copy(logcat("-T", "1").start(), out); // runs as long as the game does
                }
            } catch (Exception e) {
                Log.e(TAG, "cannot save the log (is file access allowed?)", e);
            }
        }).start();

        if (crash != null) {
            String where = previous != null && new File(previous).getParentFile().canWrite()
                    ? "The log is saved in:\n" + previous
                    : "The log could not be saved. Allow file access for HSTLoader.";
            activity.getWindow().getDecorView().postDelayed(() -> {
                if (activity.isFinishing()) return;
                new AlertDialog.Builder(activity, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                        .setTitle("The game crashed last session")
                        .setMessage(where)
                        .setPositiveButton("OK", null)
                        .show();
            }, 2000);
        }
    }

    // the last exit, if it was a crash or a freeze that was not reported yet
    private static ApplicationExitInfo lastCrash(Context context, SharedPreferences saved) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return null; // Android 11 and up only
        ActivityManager manager = context.getSystemService(ActivityManager.class);
        List<ApplicationExitInfo> exits = manager.getHistoricalProcessExitReasons(null, 0, 1);
        if (exits.isEmpty()) return null;
        ApplicationExitInfo exit = exits.get(0);
        if (exit.getTimestamp() == saved.getLong("reported", 0)) return null;
        saved.edit().putLong("reported", exit.getTimestamp()).apply();
        int reason = exit.getReason();
        boolean crashed = reason == ApplicationExitInfo.REASON_CRASH
                || reason == ApplicationExitInfo.REASON_CRASH_NATIVE
                || reason == ApplicationExitInfo.REASON_ANR;
        return crashed ? exit : null;
    }

    // appends why it died and what is left of Android's log
    private static void finish(File log, ApplicationExitInfo exit) throws Exception {
        try (OutputStream out = new FileOutputStream(log, true)) {
            out.write(("\n=== CRASH ===\n" + exit + "\n").getBytes("UTF-8"));
            copy(logcat("-d", "-t", "5000").start(), out);
        }
    }

    // writes logcat's lines to the file, without the noise
    private static void copy(Process logcat, OutputStream out) throws Exception {
        try (BufferedReader in = new BufferedReader(new InputStreamReader(logcat.getInputStream(), "UTF-8"))) {
            String line;
            next:
            while ((line = in.readLine()) != null) {
                String lower = line.toLowerCase(Locale.US);
                for (String noise : NOISE) if (lower.contains(noise)) continue next;
                out.write((line + "\n").getBytes("UTF-8"));
                out.flush(); // so little is lost if the game dies
            }
        }
    }

    private static ProcessBuilder logcat(String... options) {
        List<String> command = new ArrayList<>(Arrays.asList("logcat", "-v", "threadtime", "-b", "main,crash"));
        command.addAll(Arrays.asList(options));
        command.addAll(Arrays.asList(FILTER));
        return new ProcessBuilder(command);
    }

    private static void prune() {
        File[] logs = FOLDER.listFiles((dir, n) -> n.matches("\\d{4}-\\d\\d-\\d\\d_[\\d-]+\\.log"));
        if (logs == null) return;
        Arrays.sort(logs); // the names are dates, so oldest first
        for (int i = 0; i < logs.length - KEEP + 1; i++) logs[i].delete();
    }
}