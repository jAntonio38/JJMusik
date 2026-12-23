package app.jjmusik.reproductor;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Base64;
import android.view.WindowManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.lang.ref.WeakReference;

/** Une el reproductor (la página) con el widget, y mantiene la pantalla encendida cuando toca. */
@CapacitorPlugin(name = "Widget")
public class WidgetPlugin extends Plugin {

    private static WeakReference<WidgetPlugin> current = new WeakReference<>(null);

    /** Ya hay página escuchando los botones. */
    private boolean listening = false;

    private long drawnAt = 0;

    @Override
    public void load() {
        super.load();
        current = new WeakReference<>(this);
        // Recién abierta no suena nada, aunque el widget se hubiera quedado en "sonando".
        prefs().edit().putBoolean("playing", false).apply();
        PlayerWidget.render(getContext());
    }

    @Override
    protected void handleOnDestroy() {
        if (current.get() == this) current = new WeakReference<>(null);
        prefs().edit().putBoolean("playing", false).apply();
        PlayerWidget.render(getContext());
        super.handleOnDestroy();
    }

    /** Botón del widget pulsado cuando la página aún no estaba lista: se guarda para `ready`. */
    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        String action = intent.getStringExtra(PlayerWidget.EXTRA);
        if (action == null || send(action) || getActivity() == null) return;
        getActivity().getIntent().putExtra(PlayerWidget.EXTRA, action);
    }

    static boolean alive() {
        return current.get() != null;
    }

    /** Pasa a la página el botón pulsado. Devuelve false si la app no está abierta. */
    static boolean send(String action) {
        WidgetPlugin p = current.get();
        if (p == null || !p.listening || action == null) return false;
        JSObject data = new JSObject();
        data.put("action", action);
        p.notifyListeners("action", data);
        return true;
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PlayerWidget.PREFS, Context.MODE_PRIVATE);
    }

    /** La página está lista: devuelve el botón del widget con el que se abrió la app, si fue así. */
    @PluginMethod
    public void ready(PluginCall call) {
        listening = true;
        JSObject ret = new JSObject();
        Intent intent = getActivity() != null ? getActivity().getIntent() : null;
        String action = intent != null ? intent.getStringExtra(PlayerWidget.EXTRA) : null;
        if (action != null) {
            // Una sola vez: si la vista se reinicia no debe volver a empezar la música.
            intent.removeExtra(PlayerWidget.EXTRA);
            ret.put("action", action);
        }
        call.resolve(ret);
    }

    /** Cambia solo lo que llega: título, portada, colores, estado o posición. */
    @PluginMethod
    public void update(PluginCall call) {
        SharedPreferences.Editor e = prefs().edit();
        JSObject d = call.getData();
        if (d.has("title")) {
            e.putString("title", call.getString("title", ""));
            e.putString("artist", call.getString("artist", ""));
            e.putBoolean("live", Boolean.TRUE.equals(call.getBoolean("live", false)));
        }
        if (d.has("cover")) e.putBoolean("cover", saveCover(call.getString("cover", "")));
        if (d.has("c1")) {
            e.putInt("c1", color(call.getString("c1"), 0xFFFF2E93));
            e.putInt("c2", color(call.getString("c2"), 0xFF8B3DFF));
        }
        if (d.has("fav")) e.putBoolean("fav", Boolean.TRUE.equals(call.getBoolean("fav", false)));
        if (d.has("playing")) e.putBoolean("playing", Boolean.TRUE.equals(call.getBoolean("playing", false)));
        if (d.has("position")) {
            e.putLong("position", Math.round(call.getDouble("position", 0.0) * 1000));
            e.putLong("duration", Math.round(call.getDouble("duration", 0.0) * 1000));
            e.putFloat("rate", call.getDouble("rate", 1.0).floatValue());
            e.putLong("at", SystemClock.elapsedRealtime());
        }
        e.apply();
        boolean onlyTime = !d.has("title") && !d.has("cover") && !d.has("c1") && !d.has("fav") && !d.has("playing");
        // Para mover solo la barra de progreso basta de vez en cuando, y nunca con la pantalla apagada
        // (el tiempo avanza solo).
        if (!onlyTime || (screenOn() && SystemClock.elapsedRealtime() - drawnAt >= 9000)) {
            drawnAt = SystemClock.elapsedRealtime();
            PlayerWidget.render(getContext());
        }
        call.resolve();
    }

    private boolean screenOn() {
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        return pm == null || pm.isInteractive();
    }

    private static int color(String s, int fallback) {
        try {
            return s == null ? fallback : Color.parseColor(s);
        } catch (IllegalArgumentException ex) {
            return fallback;
        }
    }

    private boolean saveCover(String dataUrl) {
        File file = new File(getContext().getFilesDir(), PlayerWidget.COVER);
        int at = dataUrl == null ? -1 : dataUrl.indexOf(";base64,");
        if (at < 0) {
            file.delete();
            PlayerWidget.forgetCover();
            return false;
        }
        File tmp = new File(getContext().getFilesDir(), PlayerWidget.COVER + ".tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            out.write(Base64.decode(dataUrl.substring(at + 8), Base64.DEFAULT));
        } catch (Exception ex) {
            return false;
        }
        PlayerWidget.forgetCover();
        return tmp.renameTo(file);
    }

    @PluginMethod
    public void info(PluginCall call) {
        JSObject ret = new JSObject();
        AppWidgetManager m = AppWidgetManager.getInstance(getContext());
        ret.put("placed", PlayerWidget.ids(getContext()).length);
        ret.put("canPin", m != null && m.isRequestPinAppWidgetSupported());
        call.resolve(ret);
    }

    /** Pide al launcher que ofrezca poner el widget. */
    @PluginMethod
    public void pin(PluginCall call) {
        AppWidgetManager m = AppWidgetManager.getInstance(getContext());
        boolean ok = false;
        try {
            ok = m != null && m.isRequestPinAppWidgetSupported()
                && m.requestPinAppWidget(new ComponentName(getContext(), PlayerWidget.class), null, null);
        } catch (RuntimeException ignored) {
            // El launcher no lo permite: la página explica cómo ponerlo a mano.
        }
        JSObject ret = new JSObject();
        ret.put("ok", ok);
        call.resolve(ret);
    }

    /** La pantalla no se apaga sola mientras se mira la letra o el visualizador. */
    @PluginMethod
    public void keepScreenOn(PluginCall call) {
        final boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        if (getActivity() != null) {
            getActivity().runOnUiThread(() -> {
                if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }
        call.resolve();
    }
}
