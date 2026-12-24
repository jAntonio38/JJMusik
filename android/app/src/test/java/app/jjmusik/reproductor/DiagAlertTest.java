package app.jjmusik.reproductor;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;

import android.app.AlertDialog;
import android.content.Context;
import android.os.Looper;
import androidx.appcompat.app.AppCompatActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.Shadows;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowAlertDialog;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class DiagAlertTest {

    static class Call extends PluginCall {

        JSObject got;
        int times;

        Call(JSObject o) {
            super(null, "Diag", "1", "alert", o);
        }

        @Override
        public void resolve(JSObject d) {
            got = d;
            times++;
        }
    }

    public static class Screen extends AppCompatActivity {

        @Override
        protected void onCreate(android.os.Bundle b) {
            setTheme(androidx.appcompat.R.style.Theme_AppCompat);
            super.onCreate(b);
        }
    }

    private AppCompatActivity screen;
    private DiagPlugin plugin;

    @Before
    public void open() {
        screen = Robolectric.buildActivity(Screen.class).setup().get();
        plugin = new DiagPlugin() {
            @Override
            public AppCompatActivity getActivity() {
                return screen;
            }

            @Override
            public Context getContext() {
                return screen;
            }
        };
    }

    private AlertDialog show(Call call) {
        plugin.alert(call);
        Shadows.shadowOf(Looper.getMainLooper()).idle();
        return ShadowAlertDialog.getLatestAlertDialog();
    }

    private static Call call(boolean report, boolean battery) {
        JSObject o = new JSObject();
        o.put("title", "t");
        o.put("message", "m");
        o.put("report", report);
        o.put("offerBattery", battery);
        return new Call(o);
    }

    @Test
    public void unFalloOfreceReportar() {
        Call c = call(true, false);
        AlertDialog d = show(c);
        assertEquals("Reportar", d.getButton(AlertDialog.BUTTON_POSITIVE).getText().toString());
        assertEquals("Cerrar", d.getButton(AlertDialog.BUTTON_NEGATIVE).getText().toString());
        d.getButton(AlertDialog.BUTTON_POSITIVE).performClick();
        Shadows.shadowOf(Looper.getMainLooper()).idle();
        assertEquals("report", c.got.optString("action"));
        assertEquals(1, c.times);
    }

    @Test
    public void unCierreDelTelefonoOfreceElPermiso() {
        Call c = call(false, true);
        AlertDialog d = show(c);
        assertEquals("Entendido", d.getButton(AlertDialog.BUTTON_POSITIVE).getText().toString());
        assertEquals("Permitir segundo plano", d.getButton(AlertDialog.BUTTON_NEUTRAL).getText().toString());
        d.getButton(AlertDialog.BUTTON_POSITIVE).performClick();
        Shadows.shadowOf(Looper.getMainLooper()).idle();
        assertNotNull(c.got);
        assertFalse(c.got.has("action"));
    }

    @Test
    public void cerrarloConAtrasTambienResponde() {
        Call c = call(true, false);
        show(c).cancel();
        Shadows.shadowOf(Looper.getMainLooper()).idle();
        assertEquals(1, c.times);
        assertFalse(c.got.has("action"));
    }
}
