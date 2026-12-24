package app.jjmusik.reproductor;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import androidx.test.core.app.ApplicationProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.nio.charset.StandardCharsets;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.Shadows;
import org.robolectric.annotation.Config;

/** Una copia grande cerraba la app con TransactionTooLargeException mientras se elegía la carpeta. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class BackupSaveTest {

    static class Call extends PluginCall {

        JSObject ok;
        String bad;

        Call(JSObject data) {
            super(null, "Folders", "1", "saveText", data);
        }

        @Override
        public void resolve(JSObject d) {
            ok = d;
        }

        @Override
        public void reject(String m) {
            bad = m;
        }
    }

    static class Plugin extends FolderPlugin {

        int kept = -1;

        @Override
        public Context getContext() {
            return ApplicationProvider.getApplicationContext();
        }

        @Override
        public void startActivityForResult(PluginCall call, Intent intent, String callback) {
            // Lo que Capacitor mete en el estado de la pantalla.
            kept = call.getData().toString().length();
        }
    }

    private static final Uri DEST = Uri.parse("content://destino/copia.json");
    private final Context c = ApplicationProvider.getApplicationContext();
    private final File waiting = new File(c.getCacheDir(), "texto-por-guardar");

    private static Call big(String text) {
        JSObject o = new JSObject();
        o.put("name", "copia.json");
        o.put("text", text);
        return new Call(o);
    }

    @Test
    public void unaCopiaDeVariosMegasSeGuardaEntera() {
        StringBuilder b = new StringBuilder();
        for (int i = 0; b.length() < 3_000_000; i++) b.append("canción número ").append(i).append(" ñ★\n");
        String text = b.toString();
        Plugin p = new Plugin();
        Call call = big(text);
        p.saveText(call);
        assertTrue("Android guardaría " + p.kept, p.kept > 0 && p.kept < 500);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        Shadows.shadowOf(c.getContentResolver()).registerOutputStream(DEST, out);
        p.textSaved(call, new ActivityResult(Activity.RESULT_OK, new Intent().setData(DEST)));
        assertNull(call.bad);
        assertEquals(true, call.ok.optBoolean("saved"));
        assertArrayEquals(text.getBytes(StandardCharsets.UTF_8), out.toByteArray());
        assertFalse("no debe quedar una copia suelta", waiting.exists());
    }

    @Test
    public void siSeCancelaNoQuedaNada() {
        Plugin p = new Plugin();
        Call call = big("hola");
        p.saveText(call);
        p.textSaved(call, new ActivityResult(Activity.RESULT_CANCELED, null));
        assertFalse(call.ok.optBoolean("saved"));
        assertFalse(waiting.exists());
    }

    @Test
    public void sinContenidoAvisaEnVezDeGuardarVacio() {
        Plugin p = new Plugin();
        Call call = big("hola");
        p.saveText(call);
        assertTrue(waiting.delete());
        p.textSaved(call, new ActivityResult(Activity.RESULT_OK, new Intent().setData(DEST)));
        assertNull(call.ok);
        assertTrue(call.bad.contains("se perdió"));
    }
}
