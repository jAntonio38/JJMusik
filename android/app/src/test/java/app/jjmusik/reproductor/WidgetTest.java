package app.jjmusik.reproductor;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.animation.Animator;
import android.animation.AnimatorSet;
import android.animation.ValueAnimator;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Shader;
import android.graphics.drawable.Animatable;
import android.graphics.drawable.Drawable;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import android.widget.RemoteViews;
import android.widget.TextView;
import androidx.test.core.app.ApplicationProvider;
import java.io.File;
import java.io.FileOutputStream;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;
import org.robolectric.util.ReflectionHelpers;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, qualifiers = "w411dp-h900dp-xxhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class WidgetTest {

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
        int[][] tight = { { R.layout.widget_big, 330, 150 }, { R.layout.widget_poster, 230, 250 }, { R.layout.widget_row, 240, 64 }, { R.layout.widget_square, 100, 118 }, { R.layout.widget_mini, 100, 47 } };
        for (int[] s : tight) {
            View v = apply(PlayerWidget.views(app, state(true, false, true), s[0]), s[1], s[2], "justo-" + app.getResources().getResourceEntryName(s[0]));
            for (int id : new int[] { R.id.play, R.id.prev, R.id.next, R.id.fav }) {
                View b = v.findViewById(id);
                if (b == null) continue;
                android.graphics.Rect r = new android.graphics.Rect();
                assertTrue(b.getGlobalVisibleRect(r));
                assertEquals(app.getResources().getResourceEntryName(s[0]) + " " + app.getResources().getResourceEntryName(id), b.getLayoutParams().width + "x" + b.getLayoutParams().height, r.width() + "x" + r.height());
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
            { R.layout.widget_poster, 360, 370 },
            { R.layout.widget_poster, 230, 250 },
            { R.layout.widget_row, 360, 74 },
            { R.layout.widget_row, 240, 64 },
            { R.layout.widget_row, 360, 120 },
            { R.layout.widget_square, 165, 170 },
            { R.layout.widget_square, 260, 170 },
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

    private Bitmap frame(Drawable d) {
        Bitmap b = Bitmap.createBitmap(192, d.getIntrinsicHeight() == d.getIntrinsicWidth() ? 192 : 88, Bitmap.Config.ARGB_8888);
        d.setBounds(0, 0, b.getWidth(), b.getHeight());
        d.draw(new Canvas(b));
        return b;
    }

    /**
     * En un teléfono la anima el hilo gráfico, que aquí no existe: se avanza el tiempo a mano.
     * Que se repita sin fin se mira en el recurso (Robolectric lo recorta a una vuelta).
     */
    @Test
    public void barsMoveForever() throws Exception {
        for (int id : new int[] { R.drawable.widget_bars_1, R.drawable.widget_bars_2, R.drawable.widget_bars_3, R.drawable.widget_ring }) {
            Drawable d = app.getDrawable(id);
            ReflectionHelpers.callInstanceMethod(d, "forceAnimationOnUI");
            ((Animatable) d).start();
            AnimatorSet set = ReflectionHelpers.getField(ReflectionHelpers.getField(d, "mAnimatorSet"), "mSet");
            boolean ring = id == R.drawable.widget_ring;
            assertEquals(ring ? 42 : 8, set.getChildAnimations().size());
            Bitmap last = null;
            for (int t = 0; t <= 1500; t += 250) {
                for (Animator a : set.getChildAnimations()) {
                    // Uno de los del aro es un grupo (crece a lo ancho y a lo alto).
                    if (a instanceof AnimatorSet) for (Animator x : ((AnimatorSet) a).getChildAnimations()) ((ValueAnimator) x).setCurrentPlayTime(t);
                    else ((ValueAnimator) a).setCurrentPlayTime(t);
                }
                Bitmap now = frame(d);
                if (last != null) assertFalse("se mueven en " + t + " ms", last.sameAs(now));
                last = now;
                String out = System.getProperty("jj.capturas", "");
                if (!out.isEmpty()) {
                    try (FileOutputStream f = new FileOutputStream(new File(out, "mov-" + app.getResources().getResourceEntryName(id).substring(7) + "-" + t + ".png"))) {
                        now.compress(Bitmap.CompressFormat.PNG, 100, f);
                    }
                }
            }
        }
        try (java.util.Scanner s = new java.util.Scanner(new File("src/main/res/drawable/widget_bars_1.xml"), "UTF-8")) {
            assertEquals(9, s.useDelimiter("\\A").next().split("repeatCount=\"infinite\"", -1).length);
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
