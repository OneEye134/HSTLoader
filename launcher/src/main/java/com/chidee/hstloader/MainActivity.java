package com.chidee.hstloader;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.res.AssetManager;
import android.content.res.Configuration;
import android.content.res.Resources;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.view.View;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** Starts the installed game inside this app, with the Frida gadget loaded first. */
public class MainActivity extends Activity {
    private static final String GAME = "com.hgamesart.hurricanehero";
    private static final String TAG = "HSTLoader";

    // stack traces touching any of these get swallowed instead of crashing
    private static final String[] AD_PACKAGES = {
        "com.fyber.", "com.inneractive.",
        "com.google.android.gms.ads.", "com.google.ads.",
        "com.unity3d.ads.", "com.unity3d.services.ads.", "com.unity3d.services.banners.",
        "com.applovin.", "com.ironsource.", "com.mbridge.", "com.mintegral.",
        "com.bytedance.sdk.openadsdk.", "com.facebook.ads.", "com.vungle.",
        "com.chartboost.", "com.inmobi.", "com.adcolony.", "com.tapjoy.",
        "com.startapp.", "com.my.target.", "com.yandex.mobile.ads.",
        "com.amazon.device.ads.", "com.smaato.", "com.ogury."
    };

    private Context game;          // the installed game's code and files
    private Object player;         // com.unity3d.player.UnityPlayer
    private Resources resources;   // the game's resources
    private AssetManager assets;   // cached, 【entity-Unity¦canonical_name=Unity】 and ad SDKs ask often
    private ClassLoader loader;    // cached
    private ApplicationInfo info;  // cached
    private String codePath;       // cached

    // getIdentifier by name is slow, and failed lookups repeat, so remember both
    private final Map<String, Integer> ids = new ConcurrentHashMap<>();

    @Override
    protected void attachBaseContext(Context base) {
        super.attachBaseContext(base);
        installAdCrashGuard(); // before Unity or any ad SDK gets a chance to run
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
		CrashLog.start(this);
        try {
            System.loadLibrary("frida-gadget");
            Log.i(TAG, "gadget loaded");

            game = createPackageContext(GAME, CONTEXT_INCLUDE_CODE | CONTEXT_IGNORE_SECURITY);
            assets = game.getAssets();
            loader = game.getClassLoader();
            info = game.getApplicationInfo();
            codePath = game.getPackageCodePath();

            Resources r = game.getResources();
            resources = new Resources(assets, r.getDisplayMetrics(), r.getConfiguration()) {
                @Override
                public int getIdentifier(String name, String type, String pkg) {
                    // Unity and the ad SDKs ask with this app's package name,
                    // but the resources belong to the game.
                    // MainActivity.this matters: plain getPackageName() here
                    // would be Resources.getPackageName(), not the activity's.
                    String wanted = pkg == null || pkg.equals(GAME)
                            || pkg.equals(MainActivity.this.getPackageName()) ? GAME : pkg;
                    String key = wanted + "/" + type + "/" + name;
                    Integer id = ids.get(key);
                    if (id == null) {
                        id = super.getIdentifier(name, type, wanted);
                        ids.put(key, id);
                    }
                    return id;
                }
            };

            Class<?> type = loader.loadClass("com.unity3d.player.UnityPlayer");
            player = create(type);
            View view = player instanceof View ? (View) player : (View) call("getView");
            setContentView(view);
            view.requestFocus();
        } catch (Throwable e) {
            show(e);
        }
    }

    // ---- ad crash guard ----

    private static boolean adGuardInstalled;
    private static long lastAdLog;
    private static int suppressedAdLogs;
    private static long adCrashWindowStart;
    private static int adCrashCount;

    private static synchronized void installAdCrashGuard() {
        if (adGuardInstalled) return;
        adGuardInstalled = true;

        // background threads: swallow ad crashes, pass everything else through
        final Thread.UncaughtExceptionHandler previous =
                Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler(new Thread.UncaughtExceptionHandler() {
            @Override
            public void uncaughtException(Thread thread, Throwable error) {
                if (isAdError(error)) {
                    logIgnored("on thread " + thread.getName(), error);
                    return;
                }
                if (previous != null) previous.uncaughtException(thread, error);
            }
        });

        // main thread: nested loop so a swallowed crash does not kill the looper
        new Handler(Looper.getMainLooper()).post(new Runnable() {
            @Override
            public void run() {
                while (true) {
                    try {
                        Looper.loop();
                    } catch (Throwable error) {
                        if (!isAdError(error)) throw asRuntime(error);
                        logIgnored("on main thread", error);
                        // if an SDK retries in a tight loop, do not spin at full speed
                        long now = SystemClock.uptimeMillis();
                        if (now - adCrashWindowStart > 10000) {
                            adCrashWindowStart = now;
                            adCrashCount = 0;
                        }
                        if (++adCrashCount > 30) SystemClock.sleep(100);
                    }
                }
            }
        });
    }

    private static boolean isAdError(Throwable error) {
        for (Throwable t = error; t != null; t = t.getCause()) {
            // never swallow these, even if an ad SDK triggered them
            if (t instanceof VirtualMachineError || t instanceof ThreadDeath) return false;
            if (isAdClass(t.getClass().getName())) return true;
            for (StackTraceElement frame : t.getStackTrace()) {
                if (isAdClass(frame.getClassName())) return true;
            }
            if (t.getCause() == t) break;
        }
        return false;
    }

    private static boolean isAdClass(String name) {
        for (String prefix : AD_PACKAGES) {
            if (name.startsWith(prefix)) return true;
        }
        return name.contains(".ads.");
    }

    private static synchronized void logIgnored(String where, Throwable error) {
        long now = SystemClock.uptimeMillis();
        if (now - lastAdLog > 2000) {
            if (suppressedAdLogs > 0) {
                Log.w(TAG, "ignored " + suppressedAdLogs + " more ad crashes");
                suppressedAdLogs = 0;
            }
            lastAdLog = now;
            Log.w(TAG, "ignored ad crash " + where, error);
        } else {
            suppressedAdLogs++;
        }
    }

    private static RuntimeException asRuntime(Throwable error) {
        if (error instanceof RuntimeException) return (RuntimeException) error;
        if (error instanceof Error) throw (Error) error;
        return new RuntimeException(error);
    }

    // ---- Unity player ----

    // the constructor differs between Unity versions: take one that starts with a Context
    private Object create(Class<?> type) throws Exception {
        for (java.lang.reflect.Constructor<?> c : type.getConstructors()) {
            Class<?>[] params = c.getParameterTypes();
            if (params.length == 0 || !params[0].isAssignableFrom(getClass())) continue;
            Object[] args = new Object[params.length];
            args[0] = this;
            Log.i(TAG, "using " + c);
            return c.newInstance(args); // the rest are optional listeners, left null
        }
        throw new NoSuchMethodException("no usable UnityPlayer constructor");
    }

    private Object call(String name, Object... args) {
        if (player == null) return null;
        for (java.lang.reflect.Method m : player.getClass().getMethods()) {
            if (!m.getName().equals(name) || m.getParameterTypes().length != args.length) continue;
            try {
                return m.invoke(player, args);
            } catch (Exception e) {
                Log.e(TAG, name, e);
                return null;
            }
        }
        Log.w(TAG, "no method " + name);
        return null;
    }

    private void show(Throwable error) {
        Log.e(TAG, "could not start the game", error);
        TextView text = new TextView(this);
        text.setText(Log.getStackTraceString(error));
        text.setTextIsSelectable(true);
        ScrollView scroll = new ScrollView(this);
        scroll.addView(text);
        setContentView(scroll);
    }

    // once the game is loaded, Unity asks this activity for files and gets the game's
    @Override
    public AssetManager getAssets() {
        return assets != null ? assets : super.getAssets();
    }

    @Override
    public Resources getResources() {
        return resources != null ? resources : super.getResources();
    }

    @Override
    public ClassLoader getClassLoader() {
        return loader != null ? loader : super.getClassLoader();
    }

    @Override
    public ApplicationInfo getApplicationInfo() {
        return info != null ? info : super.getApplicationInfo();
    }

    @Override
    public String getPackageCodePath() {
        return codePath != null ? codePath : super.getPackageCodePath();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent); // deep links and ad returns read the latest intent
    }

    @Override
    protected void onStart() {
        super.onStart();
        call("start");
    }

    @Override
    protected void onResume() {
        super.onResume();
        call("resume");
    }

    @Override
    protected void onPause() {
        super.onPause();
        call("pause");
    }

    @Override
    protected void onStop() {
        super.onStop();
        call("stop");
    }

    @Override
    protected void onDestroy() {
        call("destroy");
        super.onDestroy();
    }

    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        call("windowFocusChanged", focused);
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        call("configurationChanged", newConfig);
    }

    @Override
    public void onLowMemory() {
        super.onLowMemory();
        call("lowMemory");
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level == TRIM_MEMORY_RUNNING_CRITICAL) call("lowMemory");
    }
}