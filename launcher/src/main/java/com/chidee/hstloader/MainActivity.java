package com.chidee.hstloader;

import android.app.Activity;
import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.res.AssetManager;
import android.content.res.Resources;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.widget.ScrollView;
import android.widget.TextView;

/** Step 1: start the installed game inside this app. No Frida yet. */
public class MainActivity extends Activity {
    private static final String GAME = "com.hgamesart.hurricanehero";
    private static final String TAG = "HSTLoader";

    private Context game;   // the installed game's code and files
    private Object player;  // com.unity3d.player.UnityPlayer
    private Resources resources; // the game's, found by the game's package name

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        try {
			System.loadLibrary("frida-gadget");
			Log.i(TAG, "gadget loaded");
            game = createPackageContext(GAME, CONTEXT_INCLUDE_CODE | CONTEXT_IGNORE_SECURITY);
            Resources r = game.getResources();
            resources = new Resources(game.getAssets(), r.getDisplayMetrics(), r.getConfiguration()) {
                @Override
                public int getIdentifier(String name, String type, String pkg) {
                    // Unity asks with this app's name, the resources belong to the game
                    return super.getIdentifier(name, type, getPackageName().equals(pkg) ? GAME : pkg);
                }
            };
            Class<?> type = game.getClassLoader().loadClass("com.unity3d.player.UnityPlayer");
            player = create(type);
            View view = player instanceof View ? (View) player : (View) call("getView");
            setContentView(view);
            view.requestFocus();
        } catch (Throwable e) {
            show(e);
        }
    }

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
    @Override public AssetManager getAssets() { return game != null ? game.getAssets() : super.getAssets(); }
    @Override public Resources getResources() { return resources != null ? resources : super.getResources(); }
    @Override public ClassLoader getClassLoader() { return game != null ? game.getClassLoader() : super.getClassLoader(); }
    @Override public ApplicationInfo getApplicationInfo() { return game != null ? game.getApplicationInfo() : super.getApplicationInfo(); }
    @Override public String getPackageCodePath() { return game != null ? game.getPackageCodePath() : super.getPackageCodePath(); }

    @Override protected void onResume() { super.onResume(); call("resume"); }
    @Override protected void onPause() { super.onPause(); call("pause"); }
    @Override protected void onDestroy() { call("destroy"); super.onDestroy(); }
    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        call("windowFocusChanged", focused);
    }
}