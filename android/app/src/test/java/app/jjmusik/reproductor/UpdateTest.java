package app.jjmusik.reproductor;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.Signature;
import androidx.test.core.app.ApplicationProvider;
import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Random;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class UpdateTest {

    @Before
    public void fresh() throws Exception {
        FreshFiles.forget();
    }

    private static PackageInfo info(String name, int code, String sign) {
        PackageInfo i = new PackageInfo();
        i.packageName = name;
        i.versionCode = code;
        i.signatures = sign == null ? null : new Signature[] { new Signature(sign) };
        return i;
    }

    @Test
    public void soloAceptaJJMusikMasNuevoYConLaMismaFirma() {
        PackageInfo mine = info("app.jjmusik.reproductor", 30, "aa");
        assertNull(UpdatePlugin.problem(mine, info("app.jjmusik.reproductor", 31, "aa")));
        assertEquals("La firma no es la de JJMusik", UpdatePlugin.problem(mine, info("app.jjmusik.reproductor", 31, "bb")));
        assertEquals("El archivo no es JJMusik", UpdatePlugin.problem(mine, info("otra.app", 99, "aa")));
        assertEquals("Ya tienes esa versión", UpdatePlugin.problem(mine, info("app.jjmusik.reproductor", 30, "aa")));
        assertEquals("Ya tienes esa versión", UpdatePlugin.problem(mine, info("app.jjmusik.reproductor", 12, "aa")));
        assertEquals("La descarga está dañada", UpdatePlugin.problem(mine, null));
    }

    @Test
    public void unArchivoCualquieraSeRechazaYSeBorra() throws Exception {
        Context c = ApplicationProvider.getApplicationContext();
        assertTrue(UpdatePlugin.dir(c).mkdirs());
        File f = UpdatePlugin.apk(c);
        Files.write(f.toPath(), "no es un apk".getBytes());
        assertNotNull(UpdatePlugin.problem(c, f));
        UpdatePlugin.clean(c);
        assertFalse(f.exists());
    }

    @Test
    public void abreElInstaladorConPermisoDeLectura() throws Exception {
        Context c = ApplicationProvider.getApplicationContext();
        UpdatePlugin.dir(c).mkdirs();
        File f = UpdatePlugin.apk(c);
        Files.write(f.toPath(), new byte[] { 1 });
        Intent i = UpdatePlugin.intent(c, f);
        assertEquals("content", i.getData().getScheme());
        assertEquals("application/vnd.android.package-archive", i.getType());
        assertTrue((i.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION) != 0);
    }

    static class Quiet extends UpdatePlugin {

        long got;

        @Override
        void progress(long g, long total) {
            got = g;
        }

        @Override
        void pause(long ms) {}
    }

    @Test
    public void siSeCortaSigueDondeIba() throws Exception {
        byte[] body = new byte[700_000];
        new Random(1).nextBytes(body);
        List<String> ranges = new ArrayList<>();
        ServerSocket s = new ServerSocket(0);
        Thread t = new Thread(() -> {
            while (!s.isClosed()) {
                try (Socket x = s.accept()) {
                    BufferedReader in = new BufferedReader(new InputStreamReader(x.getInputStream()));
                    String first = in.readLine();
                    String range = null;
                    for (String l = in.readLine(); l != null && !l.isEmpty(); l = in.readLine()) if (l.startsWith("Range:")) range = l.substring(6).trim();
                    OutputStream o = x.getOutputStream();
                    if (first.contains("/falta")) {
                        o.write("HTTP/1.1 404 No\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".getBytes());
                        continue;
                    }
                    ranges.add(range);
                    int from = range == null ? 0 : Integer.parseInt(range.replaceAll("\\D", ""));
                    o.write(("HTTP/1.1 " + (range == null ? "200 OK" : "206 Parcial") + "\r\nContent-Length: " + (body.length - from) + "\r\nConnection: close\r\n\r\n").getBytes());
                    // La primera vez se corta a la mitad.
                    o.write(body, from, (ranges.size() == 1 ? 300_000 : body.length) - from);
                    o.flush();
                } catch (IOException e) {
                    // Cerrado.
                }
            }
        });
        t.start();
        try {
            String base = "http://127.0.0.1:" + s.getLocalPort();
            File f = File.createTempFile("bajada", ".apk");
            Quiet p = new Quiet();
            p.fetch(base + "/a", f);
            assertArrayEquals(body, Files.readAllBytes(f.toPath()));
            assertEquals(body.length, p.got);
            assertNull(ranges.get(0));
            assertEquals(2, ranges.size());
            assertTrue(ranges.get(1), ranges.get(1).startsWith("bytes=") && !ranges.get(1).equals("bytes=0-"));
            File g = File.createTempFile("bajada", ".apk");
            try {
                p.fetch(base + "/falta", g);
                fail("debía fallar");
            } catch (IOException e) {
                assertEquals("El servidor respondió 404", e.getMessage());
            }
        } finally {
            s.close();
        }
    }

    @Test
    public void laDireccionEsLaPublicada() {
        assertTrue(Arrays.asList(UpdatePlugin.APK_URL.split("/")).contains("JJMusik"));
        assertTrue(UpdatePlugin.APK_URL.startsWith("https://github.com/"));
    }
}
