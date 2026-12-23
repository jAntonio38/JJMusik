package app.jjmusik.reproductor;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import androidx.media3.common.C;
import androidx.media3.exoplayer.Renderer;
import androidx.media3.test.utils.FakeRenderer;
import androidx.test.core.app.ApplicationProvider;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowLooper;

/** Emisoras de mentira que se portan como las de verdad: sin duración, sin final y sin saltos. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class AlarmRadioTest {

    private final Context app = ApplicationProvider.getApplicationContext();
    private ServerSocket server;
    private AlarmRadio radio;
    private final AtomicInteger visits = new AtomicInteger();
    private final List<String> requests = new ArrayList<>();
    private final List<String> failures = new ArrayList<>();
    private int live;
    private int lost;

    private byte[] sound(String name) throws Exception {
        try (InputStream in = getClass().getResourceAsStream("/" + name)) {
            return in.readAllBytes();
        }
    }

    /** `failFirst` visitas responden 503; `cutAfter` > 0 corta la conexión tras esas vueltas de audio. */
    private String station(String file, String type, int failFirst, int cutAfter) throws Exception {
        byte[] audio = sound(file);
        server = new ServerSocket(0);
        Thread t = new Thread(() -> {
            while (!server.isClosed()) {
                try {
                    Socket s = server.accept();
                    new Thread(() -> {
                        try (Socket c = s) {
                            StringBuilder head = new StringBuilder();
                            while (head.indexOf("\r\n\r\n") < 0) {
                                int b = c.getInputStream().read();
                                if (b < 0) return;
                                head.append((char) b);
                            }
                            synchronized (requests) {
                                requests.add(head.toString());
                            }
                            int n = visits.incrementAndGet();
                            OutputStream out = c.getOutputStream();
                            if (n <= failFirst) {
                                out.write("HTTP/1.0 503 Busy\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
                                return;
                            }
                            out.write(("HTTP/1.0 200 OK\r\nContent-Type: " + type + "\r\nicy-name: Prueba\r\nicy-br: 64\r\nCache-Control: no-cache\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
                            for (int k = 0; cutAfter == 0 || k < cutAfter; k++) {
                                out.write(audio);
                                out.flush();
                                Thread.sleep(20);
                            }
                        } catch (Exception ignored) {
                            // El reproductor cerró.
                        }
                    }).start();
                } catch (Exception e) {
                    return;
                }
            }
        });
        t.setDaemon(true);
        t.start();
        return "http://127.0.0.1:" + server.getLocalPort() + "/;stream";
    }

    private void open(String url) {
        radio = new AlarmRadio(app, url, "NavegadorDePrueba/1", new AlarmRadio.Listener() {
            @Override
            public void onLive() {
                live++;
            }

            @Override
            public void onLost() {
                lost++;
            }

            @Override
            public void onFailed(String why) {
                failures.add(why);
            }
        });
        radio.connect();
    }

    /** Deja pasar tiempo del teléfono y también del reloj real (la red es de verdad). */
    private void until(java.util.function.BooleanSupplier done) throws Exception {
        for (int i = 0; i < 600 && !done.getAsBoolean(); i++) {
            Thread.sleep(10);
            ShadowLooper.shadowMainLooper().idleFor(Duration.ofMillis(60));
        }
    }

    @Before
    public void setUp() {
        AlarmRadio.renderers = (handler, video, audio, text, metadata) -> new Renderer[] { new FakeRenderer(C.TRACK_TYPE_AUDIO) };
    }

    @After
    public void close() throws Exception {
        AlarmRadio.renderers = null;
        if (radio != null) radio.close();
        if (server != null) server.close();
    }

    @Test
    public void mp3Station() throws Exception {
        open(station("radio.mp3", "audio/mpeg", 0, 0));
        until(() -> live > 0);
        assertEquals(failures.toString(), 1, live);
        assertTrue(requests.get(0), requests.get(0).contains("NavegadorDePrueba/1"));
    }

    @Test
    public void aacStation() throws Exception {
        open(station("radio.aac", "audio/aacp", 0, 0));
        until(() -> live > 0);
        assertEquals(failures.toString(), 1, live);
    }

    @Test
    public void keepsTryingUntilItConnects() throws Exception {
        open(station("radio.mp3", "audio/mpeg", 4, 0));
        until(() -> live > 0);
        assertEquals(1, live);
        assertFalse(failures.isEmpty());
        assertTrue(failures.get(0), failures.get(0).contains("503"));
    }

    @Test
    public void comesBackAfterACut() throws Exception {
        open(station("radio.mp3", "audio/mpeg", 0, 2));
        until(() -> lost > 0 && live > 1);
        assertTrue("avisa del corte", lost > 0);
        assertTrue("y vuelve a conectar", live > 1);
    }

    @Test
    public void explainsWhenThereIsNoNetwork() throws Exception {
        open("http://127.0.0.1:1/nada");
        until(() -> !failures.isEmpty());
        assertTrue(failures.get(0), failures.get(0).contains("NETWORK_CONNECTION_FAILED"));
        assertEquals(0, live);
        // Cerrar detiene los reintentos.
        radio.close();
        int n = failures.size();
        ShadowLooper.shadowMainLooper().idleFor(Duration.ofSeconds(30));
        assertEquals(n, failures.size());
    }
}
