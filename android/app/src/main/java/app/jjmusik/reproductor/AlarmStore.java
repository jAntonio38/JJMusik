package app.jjmusik.reproductor;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Las alarmas guardadas y su programación en Android.
 *
 * Se guardan en la zona que se puede leer antes de desbloquear el teléfono: así, si se reinicia
 * de madrugada (por una actualización), la alarma suena igual.
 */
final class AlarmStore {

    static final String ACTION_RING = "app.jjmusik.reproductor.ALARMA";
    static final String EXTRA_ID = "id";
    static final int SNOOZE_MINUTES = 10;
    private static final String PREFS = "jj_alarmas";
    private static final String KEY = "lista";

    private AlarmStore() {}

    static final class Alarm {

        int id;
        int hour;
        int minute;
        /** Un bit por día: 1 lunes … 64 domingo. 0 = una sola vez. */
        int days;
        boolean enabled = true;
        String name = "";
        String url = "";
        boolean vibrate = true;
        /** Momento exacto de una alarma de una sola vez. */
        long at;
        /** Pospuesta hasta este momento (0 = no). */
        long snooze;

        static Alarm from(JSONObject o) {
            Alarm a = new Alarm();
            a.id = o.optInt("id");
            a.hour = Math.max(0, Math.min(23, o.optInt("hour")));
            a.minute = Math.max(0, Math.min(59, o.optInt("minute")));
            a.days = o.optInt("days") & 127;
            a.enabled = o.optBoolean("enabled", true);
            a.name = o.optString("name", "");
            a.url = o.optString("url", "");
            a.vibrate = o.optBoolean("vibrate", true);
            a.at = o.optLong("at");
            a.snooze = o.optLong("snooze");
            return a;
        }

        JSONObject json() throws JSONException {
            JSONObject o = new JSONObject();
            o.put("id", id);
            o.put("hour", hour);
            o.put("minute", minute);
            o.put("days", days);
            o.put("enabled", enabled);
            o.put("name", name);
            o.put("url", url);
            o.put("vibrate", vibrate);
            o.put("at", at);
            o.put("snooze", snooze);
            return o;
        }
    }

    /** Próxima vez que toca después de `now`, con la hora del reloj de esa zona. */
    static long next(int hour, int minute, int days, long now, TimeZone zone) {
        Calendar c = Calendar.getInstance(zone);
        for (int plus = 0; plus <= 8; plus++) {
            c.setTimeInMillis(now);
            c.add(Calendar.DAY_OF_YEAR, plus);
            c.set(Calendar.HOUR_OF_DAY, hour);
            c.set(Calendar.MINUTE, minute);
            c.set(Calendar.SECOND, 0);
            c.set(Calendar.MILLISECOND, 0);
            if (c.getTimeInMillis() <= now) continue;
            int bit = 1 << ((c.get(Calendar.DAY_OF_WEEK) + 5) % 7);
            if (days == 0 || (days & bit) != 0) return c.getTimeInMillis();
        }
        return 0;
    }

    private static Context safe(Context context) {
        return context.isDeviceProtectedStorage() ? context : context.createDeviceProtectedStorageContext();
    }

    private static SharedPreferences prefs(Context context) {
        return safe(context).getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static synchronized List<Alarm> load(Context context) {
        List<Alarm> list = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(prefs(context).getString(KEY, "[]"));
            for (int i = 0; i < a.length(); i++) list.add(Alarm.from(a.getJSONObject(i)));
        } catch (JSONException ignored) {
            // Lista dañada: se empieza de nuevo.
        }
        return list;
    }

    private static synchronized void write(Context context, List<Alarm> list) {
        JSONArray a = new JSONArray();
        try {
            for (Alarm x : list) a.put(x.json());
        } catch (JSONException ignored) {
            return;
        }
        // commit: el teléfono puede dormirse justo después.
        prefs(context).edit().putString(KEY, a.toString()).commit();
    }

    /** Nombre con el que la radio de la app se presenta a las emisoras. */
    static void agent(Context context, String agent) {
        prefs(context).edit().putString("agente", agent).apply();
    }

    static String agent(Context context) {
        return prefs(context).getString("agente", "");
    }

    /** Por qué no conectó la última vez ("" = conectó). */
    static void note(Context context, String text) {
        prefs(context).edit().putString("nota", text).apply();
    }

    static String note(Context context) {
        return prefs(context).getString("nota", "");
    }

    static synchronized Alarm find(Context context, int id) {
        for (Alarm a : load(context)) if (a.id == id) return a;
        return null;
    }

    /** Guarda (o cambia) una alarma y la programa. */
    static synchronized void save(Context context, Alarm alarm) {
        List<Alarm> list = load(context);
        alarm.snooze = 0;
        alarm.at = 0;
        boolean done = false;
        for (int i = 0; i < list.size(); i++) {
            if (list.get(i).id == alarm.id) {
                list.set(i, alarm);
                done = true;
            }
        }
        if (!done) list.add(alarm);
        write(context, list);
        schedule(context, System.currentTimeMillis());
    }

    static synchronized void remove(Context context, int id) {
        List<Alarm> list = load(context);
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        am.cancel(ring(context, id));
        list.removeIf((a) -> a.id == id);
        write(context, list);
    }

    /** Ya empezó a sonar: la de una vez se apaga y las demás pasan a su siguiente día. */
    static synchronized void rang(Context context, int id, long now) {
        List<Alarm> list = load(context);
        for (Alarm a : list) {
            if (a.id != id) continue;
            a.snooze = 0;
            a.at = 0;
            if (a.days == 0) a.enabled = false;
        }
        write(context, list);
        // Medio minuto de margen: si Android avisó un instante antes, no debe sonar dos veces.
        schedule(context, now + 30_000);
    }

    static synchronized void snooze(Context context, int id, long until) {
        List<Alarm> list = load(context);
        for (Alarm a : list) if (a.id == id) a.snooze = until;
        write(context, list);
        schedule(context, System.currentTimeMillis());
    }

    /** Cuándo sonará cada una (0 = no está programada). */
    static long when(Alarm a, long now) {
        if (a.snooze > now) return a.snooze;
        if (!a.enabled) return 0;
        return next(a.hour, a.minute, a.days, now, TimeZone.getDefault());
    }

    /**
     * Programa todas. Se llama al guardar y también al encender el teléfono, actualizar la app o
     * cambiar la hora, que es cuando Android olvida o descoloca las alarmas.
     */
    static synchronized void schedule(Context context, long now) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        List<Alarm> list = load(context);
        boolean changed = false;
        for (Alarm a : list) {
            // De una sola vez y se pasó con el teléfono apagado: no debe sonar mañana sin avisar.
            if (a.enabled && a.days == 0 && a.at > 0 && a.at <= now && a.snooze <= now) {
                a.enabled = false;
                changed = true;
            }
            long at = when(a, now);
            PendingIntent ring = ring(context, a.id);
            if (at == 0) {
                am.cancel(ring);
                continue;
            }
            if (a.days == 0 && a.snooze <= now && a.at != at) {
                a.at = at;
                changed = true;
            }
            PendingIntent show = PendingIntent.getActivity(
                context,
                40,
                new Intent(context, MainActivity.class).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
            );
            // "Alarma de reloj": exacta, despierta al teléfono y no la retrasa el ahorro de batería.
            am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, show), ring);
        }
        if (changed) write(context, list);
    }

    private static PendingIntent ring(Context context, int id) {
        Intent i = new Intent(context, AlarmReceiver.class).setAction(ACTION_RING).putExtra(EXTRA_ID, id);
        return PendingIntent.getBroadcast(context, 1000 + id, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }
}
