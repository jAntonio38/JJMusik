package app.jjmusik.reproductor;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorMatrix;
import android.graphics.ColorMatrixColorFilter;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.SweepGradient;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.SizeF;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.Toast;
import java.io.File;
import java.util.HashMap;
import java.util.List;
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
        // Cambió de tamaño: puede tocarle otra disposición.
        render(context);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (ACTION.equals(intent.getAction())) {
            if (WidgetPlugin.send(intent.getStringExtra(EXTRA))) return;
            // Android cerró la app sin avisar: el widget se pone al día y el siguiente toque la abre.
            render(context);
            Toast.makeText(context, "Toca otra vez para abrir JJMusik", Toast.LENGTH_SHORT).show();
            return;
        }
        super.onReceive(context, intent);
    }

    /** Disposición, ancho y alto mínimos (dp): se usa la más grande que quepa. */
    static final int[][] SIZES = {
        { R.layout.widget_mini, 100, 38 },
        { R.layout.widget_row, 240, 64 },
        { R.layout.widget_square, 100, 118 },
        // En 3×2 luce más el disco que la fila.
        { R.layout.widget_square_l, 130, 156 },
        { R.layout.widget_big, 330, 150 },
        { R.layout.widget_poster, 230, 284 },
        { R.layout.widget_poster_m, 280, 322 },
        { R.layout.widget_poster_l, 280, 364 },
    };

    private static boolean full(int layout) {
        return layout == R.layout.widget_big || layout == R.layout.widget_poster
            || layout == R.layout.widget_poster_m || layout == R.layout.widget_poster_l;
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
            // Una disposición por widget, no un paquete con todas: Android no sabe aplicar los avisos de
            // cada segundo dentro de un paquete, y la línea de progreso se quedaba congelada.
            Map<Integer, RemoteViews> made = new HashMap<>();
            for (int id : ids) {
                int layout = pick(context, manager.getAppWidgetOptions(id));
                RemoteViews v = made.get(layout);
                if (v == null) made.put(layout, v = views(context, s, layout));
                manager.updateAppWidget(id, v);
            }
        } catch (RuntimeException e) {
            // Un widget que no se pudo dibujar nunca debe parar la música.
            android.util.Log.w("JJWidget", "No se pudo dibujar", e);
        }
    }

    /** El tamaño que dice el launcher (el de la pantalla vertical, salvo que esté girada). */
    static int pick(Context context, Bundle o) {
        boolean wide = context.getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            List<SizeF> sizes = o.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES);
            if (sizes != null && !sizes.isEmpty()) {
                SizeF best = sizes.get(0);
                for (SizeF z : sizes) if (wide ? z.getWidth() > best.getWidth() : z.getWidth() < best.getWidth()) best = z;
                return pick(best.getWidth(), best.getHeight());
            }
        }
        // Recién puesto, algunos launchers aún no dicen el tamaño: se supone el normal, 4×2.
        int w = o.getInt(wide ? AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH : AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
        int h = o.getInt(wide ? AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT : AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        return w <= 0 || h <= 0 ? R.layout.widget_big : pick(w, h);
    }

    /** La disposición más grande que cabe en ese tamaño (dp). */
    static int pick(float w, float h) {
        int best = R.layout.widget_mini;
        int area = 0;
        for (int[] z : SIZES) {
            if (z[1] <= w && z[2] <= h && z[1] * z[2] > area) {
                best = z[0];
                area = z[1] * z[2];
            }
        }
        return best;
    }

    /**
     * Mueve solo el tiempo y la línea, un par de números: se manda cada segundo mientras suena y la
     * pantalla está encendida. Va con la misma disposición que el widget completo; si no, Android lo
     * tomaría por un widget distinto y lo dejaría en blanco.
     */
    static void tick(Context context) {
        try {
            int[] ids = ids(context);
            if (ids.length == 0) return;
            State s = State.load(context, true);
            if (!s.playing || s.live || s.duration <= 0) return;
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            for (int id : ids) {
                int layout = pick(context, manager.getAppWidgetOptions(id));
                if (full(layout)) manager.partiallyUpdateAppWidget(id, tickView(context, s, layout));
            }
        } catch (RuntimeException e) {
            android.util.Log.w("JJWidget", "Sin progreso", e);
        }
    }

    static RemoteViews tickView(Context context, State s, int layout) {
        RemoteViews v = new RemoteViews(context.getPackageName(), layout);
        v.setProgressBar(R.id.progress, STEPS, s.step(), false);
        return v;
    }

    /** Divisiones de la línea de progreso: tantas que cada segundo avanza menos de un punto. */
    private static final int STEPS = 4000;

    static RemoteViews views(Context context, State s, int layout) {
        RemoteViews v = new RemoteViews(context.getPackageName(), layout);
        boolean empty = s.title.isEmpty();
        boolean full = full(layout);
        boolean withDisc = full || layout == R.layout.widget_square || layout == R.layout.widget_square_l;
        v.setTextViewText(R.id.title, empty ? "JJMusik" : s.title);
        if (layout != R.layout.widget_mini) v.setTextViewText(R.id.artist, empty ? "Toca para escuchar" : s.artist);
        v.setImageViewBitmap(R.id.back, s.back());

        int accent = mix(s.c1, 0xFFFFFFFF, 0.22f);
        if (withDisc) {
            v.setImageViewBitmap(R.id.disc, s.disc(context));
            v.setViewVisibility(R.id.ring, s.playing ? View.VISIBLE : View.GONE);
            v.setViewVisibility(R.id.ring_still, s.playing ? View.GONE : View.VISIBLE);
            tint(v, R.id.ring, "setIndeterminateTintList", accent);
            tint(v, R.id.ring_still, "setImageTintList", accent);
        } else {
            int[] colors = { accent, mix(accent, mix(s.c2, 0xFFFFFFFF, 0.22f), 0.5f), mix(s.c2, 0xFFFFFFFF, 0.22f) };
            for (int i = 0; i < 3; i++) {
                v.setViewVisibility(BARS[i], s.playing ? View.VISIBLE : View.GONE);
                v.setViewVisibility(STILL[i], s.playing ? View.GONE : View.VISIBLE);
                tint(v, BARS[i], "setIndeterminateTintList", colors[i]);
                tint(v, STILL[i], "setImageTintList", colors[i]);
            }
            if (layout == R.layout.widget_row) v.setImageViewBitmap(R.id.cover, s.smallDisc(context));
        }

        v.setImageViewResource(R.id.play, s.playing ? R.drawable.widget_pause : R.drawable.widget_play);
        v.setContentDescription(R.id.play, s.playing ? "Pausar" : "Reproducir");
        tint(v, R.id.play, "setBackgroundTintList", mix(s.c1, 0xFFFFFFFF, 0.45f));
        v.setOnClickPendingIntent(R.id.play, tap(context, s, s.playing ? "pause" : "play", 1));
        if (full || layout == R.layout.widget_row) {
            v.setOnClickPendingIntent(R.id.prev, tap(context, s, "previoustrack", 2));
            v.setOnClickPendingIntent(R.id.next, tap(context, s, "nexttrack", 3));
        }
        if (full) {
            // Las emisoras se guardan aparte: el corazón es solo para canciones.
            boolean canLike = !s.live && !empty;
            v.setViewVisibility(R.id.fav, canLike ? View.VISIBLE : View.GONE);
            v.setImageViewResource(R.id.fav, s.fav ? R.drawable.widget_heart_on : R.drawable.widget_heart);
            v.setContentDescription(R.id.fav, s.fav ? "Quitar de favoritas" : "Añadir a favoritas");
            if (canLike) v.setOnClickPendingIntent(R.id.fav, tap(context, s, "favorite", 4));
            time(v, s, accent);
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
        return v;
    }

    private static void tint(RemoteViews v, int id, String method, int color) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) v.setColorStateList(id, method, ColorStateList.valueOf(color));
    }

    private static void time(RemoteViews v, State s, int accent) {
        boolean timed = !s.live && s.duration > 0;
        long now = s.positionNow();
        v.setTextViewText(R.id.brand, s.live ? "● EN VIVO" : "JJMUSIK");
        v.setTextColor(R.id.brand, s.live ? accent : 0xB8FFFFFF);
        v.setViewVisibility(R.id.times, timed ? View.VISIBLE : View.GONE);
        // En reproducción el cronómetro avanza solo, sin que la app haga nada.
        v.setChronometer(R.id.elapsed, SystemClock.elapsedRealtime() - now, null, s.playing && timed && s.rate == 1f);
        v.setTextViewText(R.id.total, timed ? " / " + clock(s.duration) : "");
        v.setProgressBar(R.id.progress, STEPS, timed ? s.step() : 0, false);
        v.setViewVisibility(R.id.progress, timed ? View.VISIBLE : View.INVISIBLE);
        tint(v, R.id.progress, "setProgressTintList", accent);
    }

    static String clock(long ms) {
        long t = ms / 1000;
        return t >= 3600
            ? String.format(java.util.Locale.ROOT, "%d:%02d:%02d", t / 3600, (t / 60) % 60, t % 60)
            : String.format(java.util.Locale.ROOT, "%02d:%02d", t / 60, t % 60);
    }

    /**
     * Con la app viva (sonando o en pausa) basta un aviso: responde al instante y no se ve nada raro.
     * Si está cerrada, el toque pasa por una pantalla invisible, que sí tiene permiso para abrirla.
     */
    private static PendingIntent tap(Context context, State s, String action, int code) {
        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        if (s.alive) {
            Intent i = new Intent(context, PlayerWidget.class)
                .setAction(ACTION)
                .putExtra(EXTRA, action)
                // Prioridad normal de toque: sin esto Android puede hacer esperar el aviso.
                .addFlags(Intent.FLAG_RECEIVER_FOREGROUND);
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
        /** La app está abierta y puede recibir los botones. */
        boolean alive;
        boolean live;
        boolean fav;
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
            s.alive = alive;
            // Si la app no está viva, no puede estar sonando.
            s.playing = alive && p.getBoolean("playing", false);
            s.live = p.getBoolean("live", false);
            s.fav = p.getBoolean("fav", false);
            s.duration = p.getLong("duration", 0);
            s.position = p.getLong("position", 0);
            s.at = p.getLong("at", 0);
            s.rate = p.getFloat("rate", 1f);
            s.c1 = p.getInt("c1", s.c1);
            s.c2 = p.getInt("c2", s.c2);
            if (p.getBoolean("cover", false)) s.cover = cover(context);
            return s;
        }

        int step() {
            return duration <= 0 ? 0 : (int) Math.min(STEPS, (positionNow() * STEPS) / duration);
        }

        long positionNow() {
            long now = SystemClock.elapsedRealtime();
            long run = playing && now >= at ? (long) ((now - at) * rate) : 0;
            return Math.max(0, Math.min(duration, position + run));
        }

        /** Fondo: la portada muy difuminada y oscurecida, o un degradado con sus colores si no hay. */
        Bitmap back() {
            synchronized (PlayerWidget.class) {
                if (cover != null && cover == artOf && artBack != null) return artBack;
            }
            int n = 48;
            Bitmap b = Bitmap.createBitmap(n, n, Bitmap.Config.ARGB_8888);
            Canvas g = new Canvas(b);
            Paint paint = new Paint(Paint.FILTER_BITMAP_FLAG | Paint.DITHER_FLAG);
            if (cover != null) {
                ColorMatrix m = new ColorMatrix();
                m.setSaturation(1.35f);
                paint.setColorFilter(new ColorMatrixColorFilter(m));
                Bitmap tiny = Bitmap.createScaledBitmap(cover, 12, 12, true);
                g.drawBitmap(tiny, null, new RectF(0, 0, n, n), paint);
                paint.setColorFilter(null);
                blur(b, 5);
                g = new Canvas(b);
                paint.setShader(new LinearGradient(0, 0, n, n, 0x8C0D0913, 0xC20A0710, Shader.TileMode.CLAMP));
            } else {
                paint.setShader(new LinearGradient(0, 0, n, n, mix(c1, 0xFF120B18, 0.5f), mix(c2, 0xFF0C0911, 0.68f), Shader.TileMode.CLAMP));
            }
            g.drawRect(0, 0, n, n, paint);
            synchronized (PlayerWidget.class) {
                keep(cover);
                artBack = b;
            }
            return b;
        }

        /** El vinilo con la portada, con margen para las barras de alrededor. */
        Bitmap disc(Context context) {
            synchronized (PlayerWidget.class) {
                if (cover != null && cover == artOf && artDisc != null) return artDisc;
            }
            Bitmap b = vinyl(context, 440, 0.68f);
            synchronized (PlayerWidget.class) {
                keep(cover);
                artDisc = b;
            }
            return b;
        }

        Bitmap smallDisc(Context context) {
            synchronized (PlayerWidget.class) {
                if (cover != null && cover == artOf && artSmall != null) return artSmall;
            }
            Bitmap b = vinyl(context, 180, 0.98f);
            synchronized (PlayerWidget.class) {
                keep(cover);
                artSmall = b;
            }
            return b;
        }

        private Bitmap vinyl(Context context, int size, float fill) {
            Bitmap b = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
            Canvas g = new Canvas(b);
            float c = size / 2f;
            float rim = c * fill;
            float art = rim * 0.84f;
            Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
            p.setColor(0xFF0C0A10);
            g.drawCircle(c, c, rim, p);
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(Math.max(1f, size / 440f));
            p.setColor(0x26FFFFFF);
            for (int k = 1; k < 4; k++) g.drawCircle(c, c, art + ((rim - art) * k) / 4f, p);
            p.setStyle(Paint.Style.FILL);
            // Opaco otra vez: la transparencia del trazo también apagaría la portada.
            p.setColor(0xFFFFFFFF);
            if (cover != null) {
                BitmapShader shader = new BitmapShader(cover, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
                float k = (art * 2) / Math.min(cover.getWidth(), cover.getHeight());
                Matrix m = new Matrix();
                m.setScale(k, k);
                m.postTranslate(c - (cover.getWidth() * k) / 2f, c - (cover.getHeight() * k) / 2f);
                shader.setLocalMatrix(m);
                p.setShader(shader);
            } else {
                p.setShader(new LinearGradient(c - art, c - art, c + art, c + art, c1, c2, Shader.TileMode.CLAMP));
            }
            g.drawCircle(c, c, art, p);
            if (cover == null) {
                // Sin portada: el logo sobre los colores de la app.
                android.graphics.drawable.Drawable logo = context.getDrawable(R.mipmap.ic_launcher_foreground);
                if (logo != null) {
                    int half = Math.round(art * 1.35f);
                    logo.setBounds(Math.round(c) - half, Math.round(c) - half, Math.round(c) + half, Math.round(c) + half);
                    g.save();
                    Path round = new Path();
                    round.addCircle(c, c, art, Path.Direction.CW);
                    g.clipPath(round);
                    g.drawColor(0xB3120A1C);
                    logo.draw(g);
                    g.restore();
                }
            }
            // Brillo del vinilo y el eje.
            p.setShader(new SweepGradient(c, c, new int[] { 0, 0x2EFFFFFF, 0, 0, 0x24FFFFFF, 0, 0 }, new float[] { 0.08f, 0.16f, 0.24f, 0.58f, 0.66f, 0.74f, 1f }));
            g.drawCircle(c, c, rim, p);
            p.setShader(null);
            if (cover != null) {
                p.setColor(0xFFFFFFFF);
                g.drawCircle(c, c, rim * 0.075f, p);
                p.setColor(0xFF0C0A10);
                g.drawCircle(c, c, rim * 0.055f, p);
            }
            return b;
        }
    }

    // ---- Dibujos de la portada actual, para no repetirlos en cada cambio.
    private static Bitmap artOf;
    private static Bitmap artBack;
    private static Bitmap artDisc;
    private static Bitmap artSmall;

    private static synchronized void keep(Bitmap cover) {
        if (artOf == cover && cover != null) return;
        artOf = cover;
        artBack = artDisc = artSmall = null;
    }

    /** Difuminado sencillo: dos pasadas de promedio en cada sentido. */
    private static void blur(Bitmap b, int r) {
        int n = b.getWidth();
        int[] a = new int[n * n];
        int[] o = new int[n * n];
        b.getPixels(a, 0, n, 0, 0, n, n);
        for (int pass = 0; pass < 4; pass++) {
            for (int y = 0; y < n; y++) {
                for (int x = 0; x < n; x++) {
                    int red = 0, green = 0, blue = 0;
                    for (int d = -r; d <= r; d++) {
                        int q = Math.max(0, Math.min(n - 1, x + d));
                        // Leer por filas y escribir por columnas alterna el sentido en cada pasada.
                        int px = a[y * n + q];
                        red += (px >> 16) & 255;
                        green += (px >> 8) & 255;
                        blue += px & 255;
                    }
                    int w = 2 * r + 1;
                    o[x * n + y] = 0xFF000000 | ((red / w) << 16) | ((green / w) << 8) | (blue / w);
                }
            }
            int[] t = a;
            a = o;
            o = t;
        }
        b.setPixels(a, 0, n, 0, 0, n, n);
    }
}
