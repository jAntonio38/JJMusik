package app.jjmusik.reproductor;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.SizeF;
import android.view.View;
import android.widget.RemoteViews;
import java.io.File;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Widget de la pantalla de inicio: lo que suena, los controles y unas barras en movimiento.
 *
 * Las barras son una animación que dibuja el propio launcher (un indicador "indeterminado"),
 * así que JJMusik no tiene que despertar para moverlas. No siguen el sonido real: se mueven
 * mientras suena y se quedan quietas en pausa.
 */
public class PlayerWidget extends AppWidgetProvider {

    static final String PREFS = "jj_widget";
    static final String COVER = "widget-portada.jpg";
    static final String ACTION = "app.jjmusik.reproductor.WIDGET";
    static final String EXTRA = "accion";

    private static final int[] BARS = { R.id.bars1, R.id.bars2, R.id.bars3 };
    private static final int[] STILL = { R.id.still1, R.id.still2, R.id.still3 };

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        render(context);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        // Desde Android 12 el launcher elige solo la disposición que cabe.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) render(context);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (ACTION.equals(intent.getAction())) {
            // La app se cerró sin avisar: el widget se pone al día y el siguiente toque la abre.
            if (!WidgetPlugin.send(intent.getStringExtra(EXTRA))) render(context);
            return;
        }
        super.onReceive(context, intent);
    }

    /** La portada ya leída, para no abrir el archivo en cada cambio. */
    private static Bitmap coverCache;

    static synchronized void forgetCover() {
        coverCache = null;
    }

    private static synchronized Bitmap cover(Context context) {
        if (coverCache == null) {
            File f = new File(context.getFilesDir(), COVER);
            if (f.exists()) coverCache = BitmapFactory.decodeFile(f.getPath());
        }
        return coverCache;
    }

    static int[] ids(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        if (manager == null) return new int[0];
        return manager.getAppWidgetIds(new ComponentName(context, PlayerWidget.class));
    }

    /** Dibuja todos los widgets puestos, con lo último que se guardó. */
    static void render(Context context) {
        try {
            int[] ids = ids(context);
            if (ids.length == 0) return;
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            State s = State.load(context, WidgetPlugin.alive());
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                Map<SizeF, RemoteViews> sizes = new LinkedHashMap<>();
                sizes.put(new SizeF(100, 38), views(context, s, R.layout.widget_mini));
                sizes.put(new SizeF(240, 64), views(context, s, R.layout.widget_row));
                sizes.put(new SizeF(100, 104), views(context, s, R.layout.widget_square));
                sizes.put(new SizeF(240, 148), views(context, s, R.layout.widget_big));
                manager.updateAppWidget(ids, new RemoteViews(sizes));
            } else {
                for (int id : ids) manager.updateAppWidget(id, views(context, s, pick(manager.getAppWidgetOptions(id))));
            }
        } catch (RuntimeException e) {
            // Un widget que no se pudo dibujar nunca debe parar la música.
            android.util.Log.w("JJWidget", "No se pudo dibujar", e);
        }
    }

    private static int pick(Bundle o) {
        int w = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250);
        int h = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 60);
        if (w >= 240 && h >= 64) return h >= 148 ? R.layout.widget_big : R.layout.widget_row;
        return h >= 104 ? R.layout.widget_square : R.layout.widget_mini;
    }

    static RemoteViews views(Context context, State s, int layout) {
        RemoteViews v = new RemoteViews(context.getPackageName(), layout);
        v.setTextViewText(R.id.title, s.title.isEmpty() ? "JJMusik" : s.title);
        if (layout != R.layout.widget_mini) v.setTextViewText(R.id.artist, s.title.isEmpty() ? "Toca para escuchar" : s.artist);

        // Fondo con los colores de la portada (en el cuadrado, la propia portada).
        boolean square = layout == R.layout.widget_square;
        if (square && s.cover != null) v.setImageViewBitmap(R.id.back, s.cover);
        else v.setImageViewBitmap(R.id.back, s.background());
        if (layout == R.layout.widget_row || layout == R.layout.widget_big) {
            if (s.cover != null) v.setImageViewBitmap(R.id.cover, s.rounded());
            else v.setImageViewResource(R.id.cover, R.mipmap.ic_launcher);
        }

        int[] tint = { s.c1, mix(s.c1, s.c2, 0.5f), s.c2 };
        for (int i = 0; i < 3; i++) {
            v.setViewVisibility(BARS[i], s.playing ? View.VISIBLE : View.GONE);
            v.setViewVisibility(STILL[i], s.playing ? View.GONE : View.VISIBLE);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                ColorStateList c = ColorStateList.valueOf(tint[i]);
                v.setColorStateList(BARS[i], "setIndeterminateTintList", c);
                v.setColorStateList(STILL[i], "setImageTintList", c);
            }
        }

        v.setImageViewResource(R.id.play, s.playing ? R.drawable.widget_pause : R.drawable.widget_play);
        v.setContentDescription(R.id.play, s.playing ? "Pausar" : "Reproducir");
        v.setOnClickPendingIntent(R.id.play, tap(context, s, s.playing ? "pause" : "play", 1));
        if (layout == R.layout.widget_row || layout == R.layout.widget_big) {
            v.setOnClickPendingIntent(R.id.prev, tap(context, s, "previoustrack", 2));
            v.setOnClickPendingIntent(R.id.next, tap(context, s, "nexttrack", 3));
        }
        v.setOnClickPendingIntent(
            android.R.id.background,
            PendingIntent.getActivity(
                context,
                10,
                new Intent(context, MainActivity.class).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
            )
        );
        if (layout == R.layout.widget_big) time(v, s);
        return v;
    }

    private static void time(RemoteViews v, State s) {
        boolean timed = !s.live && s.duration > 0;
        long now = s.positionNow();
        v.setViewVisibility(R.id.elapsed, timed ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.live, s.live ? View.VISIBLE : View.GONE);
        v.setTextColor(R.id.live, s.c1);
        // En reproducción el cronómetro avanza solo, sin que la app haga nada.
        v.setChronometer(R.id.elapsed, SystemClock.elapsedRealtime() - now, null, s.playing && timed && s.rate == 1f);
        v.setTextViewText(R.id.total, timed ? clock(s.duration) : "");
        v.setProgressBar(R.id.progress, 1000, timed ? (int) Math.min(1000, (now * 1000) / s.duration) : 0, false);
        v.setViewVisibility(R.id.progress, timed ? View.VISIBLE : View.INVISIBLE);
    }

    static String clock(long ms) {
        long t = ms / 1000;
        return t >= 3600
            ? String.format(java.util.Locale.ROOT, "%d:%02d:%02d", t / 3600, (t / 60) % 60, t % 60)
            : String.format(java.util.Locale.ROOT, "%02d:%02d", t / 60, t % 60);
    }

    /**
     * Sonando, la app está viva y basta un aviso. En pausa Android pudo cerrarla: el toque pasa
     * por una pantalla invisible, que sí tiene permiso para volver a abrirla.
     */
    private static PendingIntent tap(Context context, State s, String action, int code) {
        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        if (s.playing) {
            Intent i = new Intent(context, PlayerWidget.class).setAction(ACTION).putExtra(EXTRA, action);
            // Acción distinta por botón: si no, Android los toma por el mismo aviso.
            return PendingIntent.getBroadcast(context, code + ("pause".equals(action) ? 20 : 0), i, flags);
        }
        Intent i = new Intent(context, WidgetTapActivity.class)
            .setAction(ACTION + "." + action)
            .putExtra(EXTRA, action)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION);
        return PendingIntent.getActivity(context, code, i, flags);
    }

    static int mix(int a, int b, float t) {
        return Color.rgb(
            Math.round(Color.red(a) + (Color.red(b) - Color.red(a)) * t),
            Math.round(Color.green(a) + (Color.green(b) - Color.green(a)) * t),
            Math.round(Color.blue(a) + (Color.blue(b) - Color.blue(a)) * t)
        );
    }

    /** Lo último que contó el reproductor. */
    static final class State {

        String title = "";
        String artist = "";
        boolean playing;
        boolean live;
        long duration;
        long position;
        long at;
        float rate = 1f;
        int c1 = 0xFFFF2E93;
        int c2 = 0xFF8B3DFF;
        Bitmap cover;

        static State load(Context context, boolean alive) {
            SharedPreferences p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            State s = new State();
            s.title = p.getString("title", "");
            s.artist = p.getString("artist", "");
            // Si la app no está viva, no puede estar sonando.
            s.playing = alive && p.getBoolean("playing", false);
            s.live = p.getBoolean("live", false);
            s.duration = p.getLong("duration", 0);
            s.position = p.getLong("position", 0);
            s.at = p.getLong("at", 0);
            s.rate = p.getFloat("rate", 1f);
            s.c1 = p.getInt("c1", s.c1);
            s.c2 = p.getInt("c2", s.c2);
            if (p.getBoolean("cover", false)) s.cover = cover(context);
            return s;
        }

        long positionNow() {
            long now = SystemClock.elapsedRealtime();
            long run = playing && now >= at ? (long) ((now - at) * rate) : 0;
            return Math.max(0, Math.min(duration, position + run));
        }

        Bitmap background() {
            Bitmap b = Bitmap.createBitmap(120, 60, Bitmap.Config.ARGB_8888);
            Paint paint = new Paint();
            paint.setDither(true);
            paint.setShader(
                new LinearGradient(0, 0, 120, 60, mix(c1, 0xFF120B18, 0.58f), mix(c2, 0xFF0C0911, 0.72f), Shader.TileMode.CLAMP)
            );
            new Canvas(b).drawRect(0, 0, 120, 60, paint);
            return b;
        }

        Bitmap rounded() {
            int size = Math.min(cover.getWidth(), cover.getHeight());
            Bitmap b = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
            Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
            BitmapShader shader = new BitmapShader(cover, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
            android.graphics.Matrix m = new android.graphics.Matrix();
            m.setTranslate((size - cover.getWidth()) / 2f, (size - cover.getHeight()) / 2f);
            shader.setLocalMatrix(m);
            paint.setShader(shader);
            new Canvas(b).drawRoundRect(new RectF(0, 0, size, size), size * 0.17f, size * 0.17f, paint);
            return b;
        }
    }
}
