package app.jjmusik.reproductor;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.test.core.app.ApplicationProvider;
import java.nio.file.Files;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class ReportTest {

    @Before
    public void fresh() throws Exception {
        FreshFiles.forget();
    }

    private final Context c = ApplicationProvider.getApplicationContext();

    private static Intent inner(Intent chooser) {
        assertEquals(Intent.ACTION_CHOOSER, chooser.getAction());
        return chooser.getParcelableExtra(Intent.EXTRA_INTENT);
    }

    @Test
    public void compartirTexto() {
        Intent i = inner(ReportPlugin.intent(c, "hola", "asunto", null, null));
        assertEquals(Intent.ACTION_SEND, i.getAction());
        assertEquals("text/plain", i.getType());
        assertEquals("hola", i.getStringExtra(Intent.EXTRA_TEXT));
        assertNull("compartir no debe llevar ningún correo", i.getStringArrayExtra(Intent.EXTRA_EMAIL));
    }

    @Test
    public void compartirConCaptura() throws Exception {
        byte[] jpg = { 1, 2, 3, 4 };
        Uri u = ReportPlugin.save(c, Base64.encodeToString(jpg, Base64.NO_WRAP));
        assertArrayEquals(jpg, Files.readAllBytes(ReportPlugin.image(c).toPath()));
        Intent chooser = ReportPlugin.intent(c, "hola", "asunto", null, u);
        Intent i = inner(chooser);
        assertEquals("image/jpeg", i.getType());
        assertEquals(u, i.getParcelableExtra(Intent.EXTRA_STREAM));
        assertEquals("content", u.getScheme());
        for (Intent x : new Intent[] { i, chooser }) {
            assertTrue((x.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION) != 0);
            assertNotNull(x.getClipData());
        }
    }

    @Test
    public void correoSoloAbreAppsDeCorreo() throws Exception {
        Intent i = ReportPlugin.intent(c, "hola", "asunto", "prueba@ejemplo.com", null);
        assertEquals(Intent.ACTION_SENDTO, i.getAction());
        assertEquals("mailto:prueba@ejemplo.com", i.getDataString());
        Intent j = ReportPlugin.intent(c, "hola", "asunto", "prueba@ejemplo.com", ReportPlugin.save(c, "AQID"));
        assertEquals("mailto", j.getSelector().getData().getScheme());
        assertArrayEquals(new String[] { "prueba@ejemplo.com" }, j.getStringArrayExtra(Intent.EXTRA_EMAIL));
        assertNotNull(j.getParcelableExtra(Intent.EXTRA_STREAM));
    }
}
