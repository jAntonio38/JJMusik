package app.jjmusik.reproductor;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.app.Activity;
import android.appwidget.AppWidgetHostView;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Shader;
import android.graphics.drawable.Animatable;
import android.util.SizeF;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import android.widget.RemoteViews;
import android.widget.TextView;
import androidx.test.core.app.ApplicationProvider;
import java.io.File;
import java.io.FileOutputStream;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;
import org.robolectric.annotation.Implements;
import org.robolectric.shadow.api.Shadow;
import org.robolectric.shadows.ShadowApplication;
import org.robolectric.shadows.ShadowLooper;
import org.robolectric.shadows.ShadowViewGroup;
import org.robolectric.util.ReflectionHelpers;
import org.robolectric.util.ReflectionHelpers.ClassParameter;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, qualifiers = "w411dp-h900dp-xxhdpi", shadows = WidgetTest.RealHost.class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class WidgetTest {

    /** Robolectric trae un contenedor de widgets simplificado: vacío este, corre el de Android. */
    @Implements(AppWidgetHostView.class)
    public static class RealHost extends ShadowViewGroup {}

    private final Context app = ApplicationProvider.getApplicationContext();

    private PlayerWidget.State state(boolean playing, boolean live, boolean cover) {
        PlayerWidget.State s = new PlayerWidget.State();
        s.title = live ? "Radio Planeta 92.5" : "Una canción con un título bastante largo";
        s.artist = live ? "Radio en vivo · Nuevo León" : "Artista de prueba";
        s.playing = playing;
        s.live = live;
        s.fav = playing;
        s.duration = live ? 0 : 217_000;
        s.position = 61_000;
        s.at = android.os.SystemClock.elapsedRealtime();
        s.c1 = Color.parseColor("#ff8a5c");
        s.c2 = Color.parseColor("#c6e84a");
        if (cover) {
            s.cover = Bitmap.createBitmap(320, 320, Bitmap.Config.ARGB_8888);
            Paint p = new Paint();
            p.setShader(new LinearGradient(0, 0, 320, 320, 0xFFE4572E, 0xFF17BEBB, Shader.TileMode.CLAMP));
            Canvas g = new Canvas(s.cover);
            g.drawRect(0, 0, 320, 320, p);
            p.setShader(null);
            p.setColor(0xFFF6E27F);
            g.drawCircle(215, 120, 62, p);
            p.setColor(0xFF1D2B53);
            g.drawRect(0, 225, 320, 320, p);
        }
        return s;
    }

    @Test
    public void nothingIsCutOff() throws Exception {
        // En el tamaño más pequeño de cada disposición, los botones caben enteros.
        for (int[] s : PlayerWidget.SIZES) {
            if (s[0] == R.layout.widget_mini) s = new int[] { s[0], 100, 47 };
            View v = apply(PlayerWidget.views(app, state(true, false, true), s[0]), s[1], s[2], "justo-" + app.getResources().getResourceEntryName(s[0]));
            for (int id : new int[] { R.id.play, R.id.prev, R.id.next, R.id.fav, R.id.ring }) {
                View b = v.findViewById(id);
                if (b == null) continue;
                android.graphics.Rect r = new android.graphics.Rect();
                assertTrue(b.getGlobalVisibleRect(r));
                assertEquals(app.getResources().getResourceEntryName(s[0]) + " " + app.getResources().getResourceEntryName(id), id == R.id.ring ? b.getWidth() + "x" + b.getWidth() : b.getLayoutParams().width + "x" + b.getLayoutParams().height, r.width() + "x" + r.height());
            }
        }
    }

    /** Lo pinta como lo haría el launcher, a partir de las mismas instrucciones. */
    private View apply(RemoteViews rv, int wDp, int hDp, String name) throws Exception {
        float d = app.getResources().getDisplayMetrics().density;
        FrameLayout host = new FrameLayout(app);
        View v = rv.apply(app, host);
        host.addView(v, new FrameLayout.LayoutParams(-1, -1));
        int w = Math.round(wDp * d);
        int h = Math.round(hDp * d);
        host.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY));
        host.layout(0, 0, w, h);
        String out = System.getProperty("jj.capturas", "");
        if (!out.isEmpty()) {
            Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            host.draw(new Canvas(b));
            try (FileOutputStream f = new FileOutputStream(new File(out, name + ".png"))) {
                b.compress(Bitmap.CompressFormat.PNG, 100, f);
            }
        }
        return v;
    }

    @Test
    public void everySizeInEveryState() throws Exception {
        int[][] sizes = {
            { R.layout.widget_big, 360, 170 },
            { R.layout.widget_big, 330, 150 },
            { R.layout.widget_poster_l, 360, 370 },
            { R.layout.widget_poster_m, 300, 330 },
            { R.layout.widget_poster, 230, 284 },
            { R.layout.widget_row, 360, 74 },
            { R.layout.widget_row, 240, 64 },
            { R.layout.widget_row, 360, 120 },
            { R.layout.widget_square_l, 165, 170 },
            { R.layout.widget_square_l, 260, 170 },
            { R.layout.widget_square, 120, 118 },
            { R.layout.widget_mini, 165, 74 },
            { R.layout.widget_mini, 110, 48 },
        };
        for (int[] s : sizes) {
            String n = app.getResources().getResourceEntryName(s[0]) + "-" + s[1] + "x" + s[2];
            View v = apply(PlayerWidget.views(app, state(true, false, true), s[0]), s[1], s[2], n + "-sonando");
            boolean disc = v.findViewById(R.id.ring) != null;
            int moving = disc ? R.id.ring : R.id.bars1;
            int still = disc ? R.id.ring_still : R.id.still1;
            ProgressBar bars = v.findViewById(moving);
            assertEquals(View.VISIBLE, bars.getVisibility());
            assertEquals(View.GONE, v.findViewById(still).getVisibility());
            assertTrue("las barras son una animación", bars.getIndeterminateDrawable() instanceof Animatable);
            if (v.findViewById(R.id.fav) != null) {
                assertEquals("Quitar de favoritas", v.findViewById(R.id.fav).getContentDescription().toString());
                assertTrue(v.findViewById(R.id.fav).hasOnClickListeners());
            }
            assertEquals("Pausar", v.findViewById(R.id.play).getContentDescription().toString());
            assertTrue(v.findViewById(R.id.play).hasOnClickListeners());

            v = apply(PlayerWidget.views(app, state(false, false, false), s[0]), s[1], s[2], n + "-pausa");
            assertEquals(View.GONE, v.findViewById(moving).getVisibility());
            assertEquals("Reproducir", v.findViewById(R.id.play).getContentDescription().toString());
        }
        View v = apply(PlayerWidget.views(app, state(true, true, false), R.layout.widget_big), 360, 170, "widget_big-radio");
        assertEquals("● EN VIVO", ((TextView) v.findViewById(R.id.brand)).getText().toString());
        assertEquals(View.GONE, v.findViewById(R.id.times).getVisibility());
        assertEquals("sin corazón en la radio", View.GONE, v.findViewById(R.id.fav).getVisibility());
        // Recién instalado, sin nada que mostrar.
        v = apply(PlayerWidget.views(app, new PlayerWidget.State(), R.layout.widget_big), 360, 170, "widget_big-vacio");
        assertEquals("JJMusik", ((TextView) v.findViewById(R.id.title)).getText().toString());
    }

    private static void pass(int ms) {
        ShadowLooper.shadowMainLooper().idleFor(Duration.ofMillis(ms));
    }

    /** Cuántas imágenes distintas se ven del aro (o las barras) en ese rato, mirando cada 75 ms. */
    private int distinct(ProgressBar bar, int ms) {
        List<Bitmap> seen = new ArrayList<>();
        for (int t = 0; t < ms; t += 75) {
            pass(75);
            Bitmap b = Bitmap.createBitmap(bar.getWidth(), bar.getHeight(), Bitmap.Config.ARGB_8888);
            bar.draw(new Canvas(b));
            boolean known = false;
            for (Bitmap x : seen) known |= x.sameAs(b);
            if (!known) seen.add(b);
        }
        return seen.size();
    }

    /** Un launcher de mentira: el contenedor de widgets de Android dentro de una pantalla de verdad. */
    private AppWidgetHostView host(ActivityController<Activity> c, int wDp, int hDp) {
        float d = app.getResources().getDisplayMetrics().density;
        AppWidgetHostView h = new AppWidgetHostView(c.get());
        AppWidgetProviderInfo info = new AppWidgetProviderInfo();
        info.provider = new ComponentName(app, PlayerWidget.class);
        ActivityInfo ai = new ActivityInfo();
        ai.applicationInfo = app.getApplicationInfo();
        ai.packageName = app.getPackageName();
        ai.name = PlayerWidget.class.getName();
        ai.nonLocalizedLabel = "JJMusik";
        ReflectionHelpers.setField(info, "providerInfo", ai);
        h.setAppWidget(1, info);
        c.get().setContentView(h, new FrameLayout.LayoutParams(Math.round(wDp * d), Math.round(hDp * d)));
        return h;
    }

    private RemoteViews full(PlayerWidget.State s, int w, int h) {
        return PlayerWidget.views(app, s, PlayerWidget.pick(w, h));
    }

    /** El fallo del video: suena, pero las barras quietas; sobre todo al volver de otra app. */
    @Test
    public void moveByThemselvesAndAfterComingBack() {
        for (int[] size : new int[][] { { 360, 370 }, { 360, 170 }, { 165, 170 }, { 360, 74 } }) {
            ActivityController<Activity> c = Robolectric.buildActivity(Activity.class).setup();
            AppWidgetHostView h = host(c, size[0], size[1]);
            h.updateAppWidget(full(state(true, false, true), size[0], size[1]));
            pass(100);
            int id = h.findViewById(R.id.ring) != null ? R.id.ring : R.id.bars1;
            String where = size[0] + "x" + size[1];
            assertTrue(where + " se mueven solas", distinct(h.findViewById(id), 1500) > 12);
            // Se abre otra app y se vuelve.
            c.pause().stop();
            pass(5000);
            c.restart().start().resume();
            pass(100);
            assertTrue(where + " siguen al volver", distinct(h.findViewById(id), 1500) > 12);
            // Llegan actualizaciones completas (cambia la canción) y parciales (cada segundo).
            h.updateAppWidget(full(state(true, false, false), size[0], size[1]));
            for (int i = 0; i < 3; i++) {
                if (h.findViewById(R.id.progress) != null) h.updateAppWidget(PlayerWidget.tickView(app, state(true, false, true), PlayerWidget.pick(size[0], size[1])));
                pass(300);
            }
            assertTrue(where + " y tras las actualizaciones", distinct(h.findViewById(id), 1500) > 12);
            // En pausa, quietas.
            h.updateAppWidget(full(state(false, false, true), size[0], size[1]));
            pass(100);
            assertEquals(View.GONE, h.findViewById(id).getVisibility());
            c.pause().stop().destroy();
        }
    }

    /** El recorrido real: Android funde el aviso con lo que tenía guardado y manda ESO al launcher. */
    @Test
    public void lineMovesThroughTheSystem() {
        ActivityController<Activity> c = Robolectric.buildActivity(Activity.class).setup();
        AppWidgetHostView h = host(c, 360, 370);
        PlayerWidget.State s = state(true, false, true);
        RemoteViews stored = full(s, 360, 370);
        h.updateAppWidget(stored);
        pass(50);
        View title = h.findViewById(R.id.title);
        int last = ((ProgressBar) h.findViewById(R.id.progress)).getProgress();
        for (int sec = 1; sec <= 3; sec++) {
            s.position += 1000;
            s.at = android.os.SystemClock.elapsedRealtime();
            ReflectionHelpers.callInstanceMethod(stored, "mergeRemoteViews", ClassParameter.from(RemoteViews.class, PlayerWidget.tickView(app, s, PlayerWidget.pick(360, 370))));
            h.updateAppWidget(stored);
            pass(20);
            int now = ((ProgressBar) h.findViewById(R.id.progress)).getProgress();
            assertTrue("avanza en el segundo " + sec + " (" + last + " → " + now + ")", now > last);
            assertTrue("sin saltos", now - last < 40);
            last = now;
        }
        assertTrue("es el mismo widget, no uno nuevo", title == h.findViewById(R.id.title));
        assertEquals(s.title, ((TextView) title).getText().toString());
        // Si el launcher se reinicia, lo guardado sigue completo.
        AppWidgetHostView again = host(c, 360, 370);
        again.updateAppWidget(stored);
        pass(50);
        assertEquals(s.title, ((TextView) again.findViewById(R.id.title)).getText().toString());
        assertEquals(last, ((ProgressBar) again.findViewById(R.id.progress)).getProgress());
    }

    @Test
    public void picksTheLayoutFromWhatTheLauncherSays() {
        android.os.Bundle o = new android.os.Bundle();
        assertEquals("sin datos, 4×2", R.layout.widget_big, PlayerWidget.pick(app, o));
        o.putInt("appWidgetMinWidth", 352);
        o.putInt("appWidgetMaxWidth", 700);
        o.putInt("appWidgetMinHeight", 150);
        o.putInt("appWidgetMaxHeight", 370);
        assertEquals(R.layout.widget_poster_l, PlayerWidget.pick(app, o));
        ArrayList<SizeF> z = new ArrayList<>();
        z.add(new SizeF(700, 150));
        z.add(new SizeF(352, 175));
        o.putParcelableArrayList("appWidgetSizes", z);
        assertEquals(R.layout.widget_big, PlayerWidget.pick(app, o));
        assertEquals(R.layout.widget_row, PlayerWidget.pick(352, 90));
        assertEquals(R.layout.widget_square_l, PlayerWidget.pick(170, 175));
        assertEquals(R.layout.widget_mini, PlayerWidget.pick(170, 80));
    }

    /** Con la app viva, los botones van directo (sin pasar por una pantalla que tu teléfono anima). */
    @Test
    public void buttonsDoNotOpenAScreenWhileTheAppIsAlive() {
        for (boolean playing : new boolean[] { true, false }) {
            PlayerWidget.State s = state(playing, false, true);
            for (boolean alive : new boolean[] { true, false }) {
                s.alive = alive;
                ActivityController<Activity> c = Robolectric.buildActivity(Activity.class).setup();
                AppWidgetHostView h = host(c, 360, 170);
                h.updateAppWidget(full(s, 360, 170));
                pass(50);
                ShadowApplication sa = Shadow.extract(app);
                sa.clearBroadcastIntents();
                while (sa.getNextStartedActivity() != null) {}
                h.findViewById(R.id.play).performClick();
                pass(50);
                Intent opened = sa.getNextStartedActivity();
                if (alive) {
                    assertNull("no abre nada", opened);
                    assertEquals(playing ? "pause" : "play", sa.getBroadcastIntents().get(0).getStringExtra(PlayerWidget.EXTRA));
                } else {
                    assertEquals(WidgetTapActivity.class.getName(), opened.getComponent().getClassName());
                }
                c.pause().stop().destroy();
            }
        }
    }

    @Test
    public void deadAppIsNeverPlaying() {
        SharedPreferences p = app.getSharedPreferences(PlayerWidget.PREFS, Context.MODE_PRIVATE);
        p.edit().putBoolean("playing", true).putString("title", "X").commit();
        assertFalse(WidgetPlugin.alive());
        assertFalse(PlayerWidget.State.load(app, WidgetPlugin.alive()).playing);
        assertTrue(PlayerWidget.State.load(app, true).playing);
        assertFalse(WidgetPlugin.send("play"));
    }

    @Test
    public void clock() {
        assertEquals("03:37", PlayerWidget.clock(217_000));
        assertEquals("1:00:05", PlayerWidget.clock(3_605_000));
    }
}
