package app.jjmusik.reproductor;

import android.app.AlarmManager;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONException;
import org.json.JSONObject;

/** La página crea y cambia las alarmas por aquí. */
@CapacitorPlugin(
    name = "Alarm",
    permissions = { @Permission(alias = "notifications", strings = { "android.permission.POST_NOTIFICATIONS" }) }
)
public class AlarmPlugin extends Plugin {

    @Override
    public void load() {
        super.load();
        AlarmStore.agent(getContext(), getBridge().getWebView().getSettings().getUserAgentString());
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        // Se abrió la app con la alarma sonando: se enseña cómo pararla.
        if (AlarmService.ringing != null && getActivity() != null) {
            getActivity().startActivity(new Intent(getActivity(), AlarmActivity.class));
        }
    }

    private JSObject state() throws JSONException {
        Context c = getContext();
        long now = System.currentTimeMillis();
        JSArray list = new JSArray();
        for (AlarmStore.Alarm a : AlarmStore.load(c)) {
            JSONObject o = a.json();
            o.put("next", AlarmStore.when(a, now));
            o.put("snoozed", a.snooze > now);
            list.put(o);
        }
        JSObject ret = new JSObject();
        ret.put("alarms", list);
        ret.put("note", AlarmStore.note(c));
        ret.put("notifications", NotificationManagerCompat.from(c).areNotificationsEnabled());
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        ret.put("fullScreen", Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE || nm.canUseFullScreenIntent());
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        ret.put("exact", Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms());
        AudioManager audio = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
        ret.put("volume", audio.getStreamVolume(AudioManager.STREAM_ALARM) / (double) Math.max(1, audio.getStreamMaxVolume(AudioManager.STREAM_ALARM)));
        return ret;
    }

    private void answer(PluginCall call) {
        try {
            call.resolve(state());
        } catch (JSONException e) {
            call.reject("No se pudieron leer las alarmas", e);
        }
    }

    @PluginMethod
    public void list(PluginCall call) {
        answer(call);
    }

    @PluginMethod
    public void save(PluginCall call) {
        try {
            AlarmStore.save(getContext(), AlarmStore.Alarm.from(call.getData()));
            answer(call);
        } catch (SecurityException e) {
            call.reject("Android no deja programar alarmas a JJMusik", "PERMISO", e);
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        AlarmStore.remove(getContext(), call.getInt("id", 0));
        answer(call);
    }

    /** Suena ahora mismo, sin tocar la hora guardada. */
    @PluginMethod
    public void test(PluginCall call) {
        ContextCompat.startForegroundService(
            getContext(),
            new Intent(getContext(), AlarmService.class)
                .setAction(AlarmService.START)
                .putExtra(AlarmService.TEST, call.getData().toString())
        );
        if (getActivity() != null) {
            // Se abre cuando el servicio ya sabe qué alarma es.
            new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(
                () -> {
                    if (AlarmService.ringing != null && getActivity() != null) {
                        getActivity().startActivity(new Intent(getActivity(), AlarmActivity.class));
                    }
                },
                300
            );
        }
        call.resolve();
    }

    @PluginMethod
    public void askNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || NotificationManagerCompat.from(getContext()).areNotificationsEnabled()) {
            answer(call);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationsResult");
    }

    @PermissionCallback
    private void notificationsResult(PluginCall call) {
        answer(call);
    }

    /** Abre el ajuste de Android que falte: avisos, pantalla completa, alarmas o volumen. */
    @PluginMethod
    public void openSettings(PluginCall call) {
        String what = call.getString("what", "");
        String pkg = getContext().getPackageName();
        Intent i;
        if ("fullScreen".equals(what) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            i = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:" + pkg));
        } else if ("exact".equals(what) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            i = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + pkg));
        } else if ("volume".equals(what)) {
            i = new Intent(Settings.ACTION_SOUND_SETTINGS);
        } else {
            i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, pkg);
        }
        try {
            getActivity().startActivity(i);
        } catch (RuntimeException e) {
            getActivity().startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg)));
        }
        call.resolve();
    }
}
