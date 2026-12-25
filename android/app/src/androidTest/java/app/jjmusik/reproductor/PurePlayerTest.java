package app.jjmusik.reproductor;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import android.media.AudioFormat;
import android.net.Uri;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.TimeUnit;
import org.junit.After;
import org.junit.Test;
import org.junit.runner.RunWith;

/** En un Android de verdad: lo que sale hacia el DAC debe ser, bit a bit, lo que hay en el archivo. */
@RunWith(AndroidJUnit4.class)
public class PurePlayerTest {

    /** MD5 del sonido, calculado aparte con ffmpeg. */
    private static final String MD5_16 = "c135d23522f8f4e2b51ea147f2f9a8f0";
    private static final String MD5_24 = "af361a7bf7d727508f625608cc042814";

    private final Context app = InstrumentationRegistry.getInstrumentation().getTargetContext();
    private final Context test = InstrumentationRegistry.getInstrumentation().getContext();
    private final List<String> heard = new CopyOnWriteArrayList<>();
    private PurePlayer player;

    private Uri file(String name) throws Exception {
        File f = new File(app.getCacheDir(), name);
        try (InputStream in = test.getAssets().open(name)) {
            Files.copy(in, f.toPath(), StandardCopyOption.REPLACE_EXISTING);
        }
        return Uri.fromFile(f);
    }

    private PurePlayer open(String name, int bits, double at, boolean play) throws Exception {
        player = new PurePlayer(app, 1, file(name), bits, (long) (at * 1e6), play, (p, kind, detail) -> heard.add("error".equals(kind) ? kind + " " + detail : kind));
        return player;
    }

    private void waitFor(String kind) throws Exception {
        long end = System.nanoTime() + TimeUnit.SECONDS.toNanos(240); // sin aceleración, un Android virtual va muy lento
        while (!heard.contains(kind)) {
            for (String h : heard) assertFalse(h, h.startsWith("error"));
            assertTrue("no llegó «" + kind + "»: " + heard, System.nanoTime() < end);
            Thread.sleep(20);
        }
    }

    @After
    public void close() throws Exception {
        if (player != null) {
            player.quit();
            player.join(5000);
            assertFalse("el hilo debe terminar", player.isAlive());
        }
    }

    private String md5(String name, int bits, int packed) throws Exception {
        MessageDigest md = MessageDigest.getInstance("MD5");
        PurePlayer p = open(name, bits, 0, true);
        p.tap = (pcm, bytes) -> {
            ByteBuffer b = pcm.order(ByteOrder.LITTLE_ENDIAN);
            b.limit(b.position() + bytes);
            md.update(Pcm.stereo(b, p.encoding, 2, packed, null));
        };
        p.start();
        waitFor("ended");
        StringBuilder s = new StringBuilder();
        for (byte x : md.digest()) s.append(String.format("%02x", x));
        return s.toString();
    }

    @Test
    public void flacDe16BitsSaleIntacto() throws Exception {
        assertEquals(MD5_16, md5("tono-m16-44100.flac", 16, AudioFormat.ENCODING_PCM_16BIT));
        assertEquals(44100, player.rate);
    }

    @Test
    public void flacDe24BitsY96kSaleIntacto() throws Exception {
        assertEquals(MD5_24, md5("tono-m24-96000.flac", 24, AudioFormat.ENCODING_PCM_24BIT_PACKED));
        assertEquals(96000, player.rate);
    }

    /** Un WAV de 24 bits escrito a mano: sin comprimir también debe pasar intacto. */
    @Test
    public void wavDe24BitsSaleIntacto() throws Exception {
        byte[] pcm = new byte[48000 / 2 * 6];
        new java.util.Random(5).nextBytes(pcm);
        // Bajito: es ruido.
        for (int i = 2; i < pcm.length; i += 3) pcm[i] = (byte) (pcm[i] >> 5);
        ByteBuffer w = ByteBuffer.allocate(44 + pcm.length).order(ByteOrder.LITTLE_ENDIAN);
        w.put("RIFF".getBytes()).putInt(36 + pcm.length).put("WAVEfmt ".getBytes()).putInt(16).putShort((short) 1).putShort((short) 2);
        w.putInt(48000).putInt(48000 * 6).putShort((short) 6).putShort((short) 24).put("data".getBytes()).putInt(pcm.length).put(pcm);
        File f = new File(app.getCacheDir(), "ruido.wav");
        Files.write(f.toPath(), w.array());
        java.io.ByteArrayOutputStream got = new java.io.ByteArrayOutputStream();
        player = new PurePlayer(app, 1, Uri.fromFile(f), 24, 0, true, (p, kind, detail) -> heard.add("error".equals(kind) ? kind + " " + detail : kind));
        player.tap = (b, bytes) -> {
            b.order(ByteOrder.LITTLE_ENDIAN).limit(b.position() + bytes);
            ByteBuffer o = Pcm.stereo(b, player.encoding, 2, AudioFormat.ENCODING_PCM_24BIT_PACKED, null);
            byte[] x = new byte[o.remaining()];
            o.get(x);
            got.write(x, 0, x.length);
        };
        player.start();
        waitFor("ended");
        org.junit.Assert.assertArrayEquals(pcm, got.toByteArray());
    }

    /** Los comprimidos no tienen «bits originales», pero deben sonar enteros y terminar. */
    @Test
    public void losFormatosComprimidosSuenanEnteros() throws Exception {
        for (String name : new String[] { "corta.mp3", "corta.m4a", "corta.ogg", "corta.opus" }) {
            heard.clear();
            long[] frames = { 0 };
            PurePlayer p = open(name, 16, 0, true);
            p.tap = (pcm, bytes) -> frames[0] += bytes / 4;
            p.start();
            waitFor("ended");
            assertEquals(name, 1.0, frames[0] / (double) p.rate, 0.12);
            p.quit();
            p.join(5000);
        }
    }

    @Test
    public void sinDacNoPresumeDeSerlo() throws Exception {
        open("tono-m16-44100.flac", 16, 0, true).start();
        waitFor("playing");
        assertFalse(player.bitPerfect);
        assertEquals("sin-dac", player.why);
        assertEquals(1.5, player.duration, 0.05);
    }

    @Test
    public void abreEnPausaYEmpiezaDondeSePide() throws Exception {
        open("tono-m16-44100.flac", 16, 0.5, false).start();
        waitFor("loaded");
        Thread.sleep(300);
        assertFalse("en pausa no suena", heard.contains("playing"));
        assertEquals(0.5, player.position(), 0.05);
        player.play();
        waitFor("playing");
        assertTrue(player.position() >= 0.45);
        waitFor("ended");
    }

    @Test
    public void pausaSaltaYSigue() throws Exception {
        open("tono-m16-44100.flac", 16, 0, true).start();
        waitFor("playing");
        player.pausePlay();
        waitFor("paused");
        double at = player.position();
        Thread.sleep(400);
        assertEquals("en pausa no avanza", at, player.position(), 0.03);
        heard.clear();
        player.seek(1.0);
        waitFor("seeked");
        assertEquals(1.0, player.position(), 0.05);
        player.play();
        waitFor("ended");
        // Y otra vez desde el principio.
        heard.clear();
        player.seek(0);
        player.play();
        waitFor("playing");
        assertTrue(player.position() < 0.9);
    }

    @Test
    public void unArchivoRotoAvisa() throws Exception {
        File f = new File(app.getCacheDir(), "roto.flac");
        Files.write(f.toPath(), new byte[] { 1, 2, 3, 4 });
        player = new PurePlayer(app, 1, Uri.fromFile(f), 16, 0, true, (p, kind, detail) -> heard.add(kind));
        player.start();
        long end = System.nanoTime() + TimeUnit.SECONDS.toNanos(20);
        while (!heard.contains("error") && System.nanoTime() < end) Thread.sleep(20);
        assertTrue(heard.toString(), heard.contains("error"));
    }
}
