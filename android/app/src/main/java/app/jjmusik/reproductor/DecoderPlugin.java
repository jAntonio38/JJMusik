package app.jjmusik.reproductor;

import android.content.Context;
import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaCodecList;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.net.Uri;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import androidx.media3.decoder.ffmpeg.JJFfmpeg;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Decodifica con los códecs del teléfono (MediaCodec) los formatos que el motor web
 * no sabe reproducir, sobre todo Dolby (AC-3 y E-AC-3 / Dolby Digital Plus / Atmos).
 * El resultado es un WAV estéreo en la caché que SongWebViewClient sirve en
 * /_jjmusik_cancion/?c=<nombre>, así siguen funcionando el ecualizador y el visualizador.
 */
@CapacitorPlugin(name = "Decoder")
public class DecoderPlugin extends Plugin {

    static final String DIR = "decodificado";
    private static final long CACHE_LIMIT = 700L * 1024 * 1024;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();

    /**
     * Conversiones en curso, por nombre del WAV final. Mientras se convierte, la canción
     * ya suena: SongWebViewClient lee del archivo a medio escribir y espera lo que falte.
     */
    static final ConcurrentHashMap<String, Live> LIVE = new ConcurrentHashMap<>();

    static final class Live {

        final File part;
        final Object lock = new Object();
        /** Duración del original (µs); con ella se sabe de antemano el tamaño exacto del WAV. */
        long durationUs = -1;
        /** Tamaño final del WAV (cabecera incluida), o -1 si aún no se sabe. */
        volatile long total = -1;
        /** Bytes ya escritos en el disco. */
        volatile long written;
        volatile boolean done;
        volatile boolean failed;
        volatile int rate;
        volatile Info info;
        /** Se llama (una vez) cuando ya hay audio suficiente para empezar a sonar. */
        Runnable onReady;
        private volatile boolean readyFired;

        Live(File part) {
            this.part = part;
        }

        void advance(long bytes) {
            synchronized (lock) {
                written = bytes;
                lock.notifyAll();
            }
        }

        void ready() {
            if (readyFired || onReady == null) return;
            readyFired = true;
            onReady.run();
        }

        boolean isReady() {
            return readyFired;
        }

        void end(boolean ok) {
            synchronized (lock) {
                if (ok) done = true;
                else failed = true;
                lock.notifyAll();
            }
        }
    }

    static File cacheDir(Context ctx) {
        File d = new File(ctx.getCacheDir(), DIR);
        //noinspection ResultOfMethodCallIgnored
        d.mkdirs();
        return d;
    }

    private static String safe(String s) {
        return s == null ? "" : s.replaceAll("[^A-Za-z0-9_-]", "");
    }

    // ---------- qué decodificadores Dolby tiene el teléfono

    @PluginMethod
    public void codecs(PluginCall call) {
        JSArray names = new JSArray();
        JSArray types = new JSArray();
        List<String> seen = new ArrayList<>();
        for (MediaCodecInfo info : new MediaCodecList(MediaCodecList.ALL_CODECS).getCodecInfos()) {
            if (info.isEncoder()) continue;
            for (String t : info.getSupportedTypes()) {
                String low = t.toLowerCase(Locale.US);
                if (low.contains("ac3") || low.contains("ac4") || low.contains("dts") || low.contains("truehd") || low.contains("mlp")) {
                    names.put(info.getName() + " (" + t + ")");
                    if (!seen.contains(low)) {
                        seen.add(low);
                        types.put(low);
                    }
                }
            }
        }
        JSObject ret = new JSObject();
        ret.put("names", names);
        ret.put("types", types);
        call.resolve(ret);
    }

    // ---------- canciones añadidas con «Añadir» (no tienen uri): la página manda los bytes

    @PluginMethod
    public void write(PluginCall call) {
        String name = safe(call.getString("name"));
        String data = call.getString("data", "");
        boolean append = Boolean.TRUE.equals(call.getBoolean("append", false));
        if (name.isEmpty()) {
            call.reject("Falta el nombre");
            return;
        }
        try (OutputStream out = new FileOutputStream(new File(cacheDir(getContext()), "in-" + name), append)) {
            out.write(Base64.decode(data, Base64.DEFAULT));
            call.resolve();
        } catch (Exception e) {
            call.reject("No se pudo guardar: " + e.getMessage());
        }
    }

    // ---------- decodificar

    @PluginMethod
    public void decode(PluginCall call) {
        final String key = safe(call.getString("key"));
        final String uri = call.getString("uri");
        final String input = safe(call.getString("input"));
        if (key.isEmpty() || ((uri == null || uri.isEmpty()) && input.isEmpty())) {
            call.reject("Faltan datos", "BAD_ARGS");
            return;
        }
        final File dir = cacheDir(getContext());
        final File out = new File(dir, key + ".wav");
        if (out.exists() && out.length() > 44) {
            //noinspection ResultOfMethodCallIgnored
            out.setLastModified(System.currentTimeMillis());
            call.resolve(result(out, null));
            return;
        }
        final String name = out.getName();
        Live running = LIVE.get(name);
        if (running != null) {
            // Ya se está convirtiendo: se usa esa misma conversión.
            if (running.isReady()) call.resolve(liveResult(name, running));
            else worker.execute(() -> {
                if (out.exists()) call.resolve(result(out, null));
                else call.reject("No se pudo decodificar", "DECODE_FAILED");
            });
            return;
        }
        final File part = new File(dir, key + ".part");
        final Live live = new Live(part);
        // Ya hay audio para empezar: la página recibe la dirección y sigue convirtiéndose detrás.
        live.onReady = () -> call.resolve(liveResult(name, live));
        LIVE.put(name, live);
        worker.execute(() -> {
            File in = input.isEmpty() ? null : new File(dir, "in-" + input);
            try {
                Info info = decodeTo(uri != null && !uri.isEmpty() ? Uri.parse(uri) : null, in, part, live);
                live.end(true);
                if (!part.renameTo(out)) throw new IOException("No se pudo guardar el audio");
                trimCache(dir, out);
                if (!live.isReady()) call.resolve(result(out, info));
            } catch (NoDecoder e) {
                live.end(false);
                //noinspection ResultOfMethodCallIgnored
                part.delete();
                if (!live.isReady()) call.reject(e.getMessage(), "NO_DECODER");
            } catch (Throwable e) {
                live.end(false);
                //noinspection ResultOfMethodCallIgnored
                part.delete();
                if (!live.isReady()) call.reject("No se pudo decodificar: " + e.getMessage(), "DECODE_FAILED");
            } finally {
                LIVE.remove(name);
                //noinspection ResultOfMethodCallIgnored
                if (in != null) in.delete();
            }
        });
    }

    private JSObject liveResult(String name, Live live) {
        JSObject ret = new JSObject();
        ret.put("url", SongWebViewClient.PATH + "?c=" + name);
        ret.put("duration", Math.max(0, live.total - 44) / 4.0 / Math.max(1, live.rate));
        ret.put("streaming", true);
        Info info = live.info;
        if (info != null) {
            ret.put("decoder", info.decoder);
            ret.put("mime", info.mime);
            ret.put("channels", info.channels);
            ret.put("sampleRate", info.rate);
        }
        return ret;
    }

    private JSObject result(File wav, Info info) {
        JSObject ret = new JSObject();
        ret.put("url", SongWebViewClient.PATH + "?c=" + wav.getName());
        long bytes = Math.max(0, wav.length() - 44);
        ret.put("duration", bytes / 4.0 / Math.max(1, readRate(wav)));
        if (info != null) {
            ret.put("decoder", info.decoder);
            ret.put("mime", info.mime);
            ret.put("channels", info.channels);
            ret.put("sampleRate", info.rate);
        }
        return ret;
    }

    private static int readRate(File wav) {
        try (RandomAccessFile f = new RandomAccessFile(wav, "r")) {
            f.seek(24);
            byte[] b = new byte[4];
            f.readFully(b);
            return ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN).getInt();
        } catch (Exception e) {
            return 48000;
        }
    }

    private static void trimCache(File dir, File keep) {
        File[] files = dir.listFiles((d, n) -> n.endsWith(".wav"));
        if (files == null) return;
        Arrays.sort(files, (a, b) -> Long.compare(b.lastModified(), a.lastModified()));
        long total = 0;
        for (File f : files) {
            total += f.length();
            //noinspection ResultOfMethodCallIgnored
            if (total > CACHE_LIMIT && !f.equals(keep)) f.delete();
        }
    }

    static final class NoDecoder extends Exception {

        NoDecoder(String m) {
            super(m);
        }
    }

    static final class Info {

        String decoder = "";
        String mime = "";
        int channels;
        int rate;
    }

    /** Da al decodificador un bloque de audio comprimido cada vez. */
    interface Feeder {
        /** Copia el siguiente bloque en {@code buf}; devuelve su tamaño o -1 al terminar. */
        int fill(ByteBuffer buf) throws IOException;

        long ptsUs();

        void close();
    }

    /** Abre el archivo: formato + quien entrega los bloques comprimidos. */
    private Src open(Uri uri, File in) throws Exception {
        Context ctx = getContext();
        MediaExtractor ex = new MediaExtractor();
        MediaFormat fmt = null;
        try {
            if (uri != null) ex.setDataSource(ctx, uri, null);
            else ex.setDataSource(in.getPath());
            for (int i = 0; i < ex.getTrackCount(); i++) {
                MediaFormat f = ex.getTrackFormat(i);
                String m = f.getString(MediaFormat.KEY_MIME);
                if (m != null && m.startsWith("audio/")) {
                    ex.selectTrack(i);
                    fmt = f;
                    break;
                }
            }
        } catch (Exception ignored) {
            // Contenedor que Android no abre (p. ej. .ec3 / .ac3 «a pelo»): se lee a mano abajo.
        }

        Feeder feeder;
        if (fmt != null) {
            final MediaExtractor e = ex;
            feeder = new Feeder() {
                long pts;

                @Override
                public int fill(ByteBuffer buf) {
                    int n = e.readSampleData(buf, 0);
                    if (n < 0) return -1;
                    pts = e.getSampleTime();
                    e.advance();
                    return n;
                }

                @Override
                public long ptsUs() {
                    return pts;
                }

                @Override
                public void close() {
                    e.release();
                }
            };
        } else {
            ex.release();
            InputStream raw = uri != null ? ctx.getContentResolver().openInputStream(uri) : new FileInputStream(in);
            if (raw == null) throw new IOException("No se pudo abrir el archivo");
            RawDolby r = new RawDolby(new BufferedInputStream(raw, 64 * 1024));
            if (!r.probe()) {
                r.close();
                throw new NoDecoder("Formato que Android no reconoce");
            }
            fmt = MediaFormat.createAudioFormat(r.mime, r.rate, r.channels);
            feeder = r;
        }

        return new Src(fmt, feeder);
    }

    static final class Src {

        final MediaFormat fmt;
        final Feeder feeder;

        Src(MediaFormat fmt, Feeder feeder) {
            this.fmt = fmt;
            this.feeder = feeder;
        }
    }

    private static boolean isDolbyLike(String mime) {
        String m = mime == null ? "" : mime.toLowerCase(Locale.US);
        return m.contains("ac3") || m.contains("ac-3") || m.contains("truehd") || m.contains("true-hd") || m.contains("dts") || m.contains("mlp");
    }

    /**
     * Dolby, TrueHD y DTS: primero FFmpeg (no depende del teléfono: muchos no traen
     * decodificador Dolby o lo limitan a sus propias apps); si no, el códec del teléfono.
     * Otros formatos: al revés.
     */
    private Info decodeTo(Uri uri, File in, File wav, Live live) throws Exception {
        Src first = open(uri, in);
        String mime = first.fmt.getString(MediaFormat.KEY_MIME);
        if (first.fmt.containsKey(MediaFormat.KEY_DURATION)) live.durationUs = first.fmt.getLong(MediaFormat.KEY_DURATION);
        boolean ffmpegFirst = isDolbyLike(mime);
        List<String> errors = new ArrayList<>();
        Src src = first;
        for (int attempt = 0; attempt < 2; attempt++) {
            boolean useFfmpeg = (attempt == 0) == ffmpegFirst;
            if (src == null) src = open(uri, in);
            try {
                if (useFfmpeg) {
                    if (!JJFfmpeg.available(mime)) {
                        errors.add("FFmpeg no soporta " + mime);
                        continue;
                    }
                    return runFfmpeg(src.fmt, src.feeder, wav, live);
                }
                return run(src.fmt, src.feeder, wav, live);
            } catch (Throwable e) {
                // Si ya estaba sonando, no se puede empezar otra vez con otro decodificador.
                if (live.isReady()) throw e;
                errors.add((useFfmpeg ? "FFmpeg: " : "Teléfono: ") + e.getMessage());
            } finally {
                if (src != null) src.feeder.close();
                src = null;
            }
        }
        String msg = String.join(" · ", errors);
        if (errors.stream().allMatch(x -> x.contains("no soporta") || x.contains("no tiene decodificador"))) throw new NoDecoder(msg);
        throw new IOException(msg);
    }

    private Info runFfmpeg(MediaFormat fmt, Feeder feeder, File wav, Live live) throws Exception {
        Info info = new Info();
        String mime = fmt.getString(MediaFormat.KEY_MIME);
        info.decoder = "FFmpeg";
        info.mime = mime;
        live.info = info;
        int ch = fmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT) ? fmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT) : 2;
        int rate = fmt.containsKey(MediaFormat.KEY_SAMPLE_RATE) ? fmt.getInteger(MediaFormat.KEY_SAMPLE_RATE) : 48000;
        List<byte[]> init = new ArrayList<>();
        for (int i = 0; i < 3; i++) {
            ByteBuffer b = fmt.getByteBuffer("csd-" + i);
            if (b == null) break;
            ByteBuffer d = b.duplicate();
            d.position(0);
            byte[] arr = new byte[d.remaining()];
            d.get(arr);
            init.add(arr);
        }
        final WavWriter out = new WavWriter(wav, live);
        final int[] state = { rate, -1, 0 }; // frecuencia, canales, canales originales
        final float[][][] gains = { null };
        boolean ok = false;
        try {
            info.decoder = JJFfmpeg.decode(
                mime,
                ch,
                rate,
                init,
                new JJFfmpeg.Source() {
                    @Override
                    public int fill(ByteBuffer buf) throws Exception {
                        return feeder.fill(buf);
                    }

                    @Override
                    public long ptsUs() {
                        return feeder.ptsUs();
                    }
                },
                (data, channels, sampleRate) -> {
                    if (channels != state[1]) {
                        state[1] = channels;
                        gains[0] = Downmix.gains(channels, 0);
                    }
                    if (sampleRate > 0) state[0] = sampleRate;
                    state[2] = Math.max(state[2], channels);
                    out.write(data, channels, AudioFormat.ENCODING_PCM_16BIT, gains[0], state[0]);
                }
            );
            ok = true;
        } finally {
            if (ok) out.finish(state[0]);
            else out.abort();
        }
        info.mime = mime;
        info.channels = state[2];
        info.rate = state[0];
        return info;
    }

    private static MediaCodec createDecoder(MediaFormat fmt, Info info) throws NoDecoder {
        String mime = fmt.getString(MediaFormat.KEY_MIME);
        List<String> tries = new ArrayList<>();
        tries.add(mime);
        // Dolby Atmos (E-AC-3 JOC): si no hay decodificador propio, el de E-AC-3 lo reproduce igual.
        if ("audio/eac3-joc".equals(mime)) tries.add(MediaFormat.MIMETYPE_AUDIO_EAC3);
        for (String m : tries) {
            fmt.setString(MediaFormat.KEY_MIME, m);
            String name = null;
            try {
                name = new MediaCodecList(MediaCodecList.ALL_CODECS).findDecoderForFormat(fmt);
            } catch (Exception ignored) {
                // Se intenta por tipo.
            }
            try {
                MediaCodec c = name != null ? MediaCodec.createByCodecName(name) : MediaCodec.createDecoderByType(m);
                info.decoder = c.getName();
                info.mime = m;
                return c;
            } catch (Exception ignored) {
                // Siguiente opción.
            }
        }
        throw new NoDecoder("Este teléfono no tiene decodificador para " + mime);
    }

    private Info run(MediaFormat fmt, Feeder feeder, File wav, Live live) throws Exception {
        Info info = new Info();
        live.info = info;
        // Pide al decodificador que ya entregue estéreo (Dolby lo hace con su propio downmix).
        fmt.setInteger("max-output-channel-count", 2);
        MediaCodec codec = createDecoder(fmt, info);
        int channels = fmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT) ? fmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT) : 2;
        int rate = fmt.containsKey(MediaFormat.KEY_SAMPLE_RATE) ? fmt.getInteger(MediaFormat.KEY_SAMPLE_RATE) : 48000;
        int encoding = AudioFormat.ENCODING_PCM_16BIT;
        int mask = 0;
        float[][] gains = Downmix.gains(channels, mask);

        try {
            codec.configure(fmt, null, null, 0);
        } catch (Exception e) {
            codec.release();
            throw new NoDecoder("El decodificador no acepta este audio (" + info.mime + ")");
        }
        codec.start();

        WavWriter out = new WavWriter(wav, live);
        info.channels = channels;
        info.rate = rate;
        MediaCodec.BufferInfo bi = new MediaCodec.BufferInfo();
        boolean inEnd = false;
        boolean outEnd = false;
        int idle = 0;
        boolean wroteAny = false;
        boolean ok = false;
        try {
            while (!outEnd) {
                boolean progress = false;
                if (!inEnd) {
                    int ii = codec.dequeueInputBuffer(5000);
                    if (ii >= 0) {
                        ByteBuffer b = codec.getInputBuffer(ii);
                        if (b == null) continue;
                        b.clear();
                        int n = feeder.fill(b);
                        if (n < 0) {
                            codec.queueInputBuffer(ii, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                            inEnd = true;
                        } else {
                            codec.queueInputBuffer(ii, 0, n, feeder.ptsUs(), 0);
                        }
                        progress = true;
                    }
                }
                int oi = codec.dequeueOutputBuffer(bi, 5000);
                if (oi == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    MediaFormat of = codec.getOutputFormat();
                    if (of.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) channels = of.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                    if (of.containsKey(MediaFormat.KEY_SAMPLE_RATE)) rate = of.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                    if (of.containsKey(MediaFormat.KEY_PCM_ENCODING)) encoding = of.getInteger(MediaFormat.KEY_PCM_ENCODING);
                    mask = of.containsKey(MediaFormat.KEY_CHANNEL_MASK) ? of.getInteger(MediaFormat.KEY_CHANNEL_MASK) : 0;
                    gains = Downmix.gains(channels, mask);
                    progress = true;
                } else if (oi >= 0) {
                    ByteBuffer ob = codec.getOutputBuffer(oi);
                    if (ob != null && bi.size > 0) {
                        ob.position(bi.offset);
                        ob.limit(bi.offset + bi.size);
                        out.write(ob.slice().order(ByteOrder.nativeOrder()), channels, encoding, gains, rate);
                        wroteAny = true;
                    }
                    codec.releaseOutputBuffer(oi, false);
                    if ((bi.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) outEnd = true;
                    progress = true;
                }
                idle = progress ? 0 : idle + 1;
                // 3 s sin nada que hacer después de terminar la entrada: se da por acabado.
                if (inEnd && idle > 300) break;
                if (idle > 4000) throw new IOException("El decodificador dejó de responder");
            }
            ok = wroteAny;
        } finally {
            try {
                codec.stop();
            } catch (Exception ignored) {
                // Nada.
            }
            codec.release();
            if (ok) out.finish(rate);
            else out.abort();
        }
        if (!wroteAny) throw new IOException("El decodificador no devolvió audio");
        info.channels = channels;
        info.rate = rate;
        return info;
    }

    // ---------- WAV estéreo de 16 bits

    static final class WavWriter {

        private final File file;
        private final OutputStream out;
        private final Live live;
        private long dataBytes;
        private final byte[] chunk = new byte[64 * 1024];
        private int used;
        private boolean begun;
        /** Tamaño fijo de los datos (modo «sonar mientras convierte»), o -1. */
        private long limit = -1;
        private int rate;

        WavWriter(File file, Live live) throws IOException {
            this.file = file;
            this.live = live;
            this.out = new BufferedOutputStream(new FileOutputStream(file), 256 * 1024);
        }

        /** Con el primer audio ya se sabe la frecuencia: se escribe la cabecera definitiva. */
        private void begin(int sampleRate) throws IOException {
            begun = true;
            rate = sampleRate > 0 ? sampleRate : 48000;
            if (live != null && live.durationUs > 0) {
                long frames = Math.round(live.durationUs / 1_000_000.0 * rate);
                limit = Math.min(frames * 4, 0xFFFFFFFFL - 44);
                live.rate = rate;
                live.total = 44 + limit;
                out.write(header(rate, limit));
            } else {
                out.write(new byte[44]);
            }
        }

        private static byte[] header(int rate, long data) {
            ByteBuffer h = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN);
            h.put(new byte[] { 'R', 'I', 'F', 'F' }).putInt((int) Math.min(0xFFFFFFFFL, 36 + data));
            h.put(new byte[] { 'W', 'A', 'V', 'E', 'f', 'm', 't', ' ' }).putInt(16);
            h.putShort((short) 1).putShort((short) 2).putInt(rate).putInt(rate * 4).putShort((short) 4).putShort((short) 16);
            h.put(new byte[] { 'd', 'a', 't', 'a' }).putInt((int) Math.min(0xFFFFFFFFL, data));
            return h.array();
        }

        void write(ByteBuffer pcm, int channels, int encoding, float[][] gains, int sampleRate) throws IOException {
            if (!begun) begin(sampleRate);
            int bps = encoding == AudioFormat.ENCODING_PCM_FLOAT || encoding == AudioFormat.ENCODING_PCM_32BIT ? 4
                : encoding == AudioFormat.ENCODING_PCM_24BIT_PACKED ? 3
                : encoding == AudioFormat.ENCODING_PCM_8BIT ? 1 : 2;
            int frames = pcm.remaining() / (bps * Math.max(1, channels));
            float[] s = new float[channels];
            for (int f = 0; f < frames; f++) {
                for (int c = 0; c < channels; c++) s[c] = sample(pcm, encoding, bps);
                float l;
                float r;
                if (channels == 1) {
                    l = s[0];
                    r = s[0];
                } else if (channels == 2) {
                    l = s[0];
                    r = s[1];
                } else {
                    l = 0;
                    r = 0;
                    for (int c = 0; c < channels; c++) {
                        l += s[c] * gains[c][0];
                        r += s[c] * gains[c][1];
                    }
                }
                put(l);
                put(r);
            }
        }

        private static float sample(ByteBuffer b, int encoding, int bps) {
            switch (bps) {
                case 4:
                    return encoding == AudioFormat.ENCODING_PCM_FLOAT ? b.getFloat() : b.getInt() / 2147483648f;
                case 3: {
                    int v = (b.get() & 0xFF) | ((b.get() & 0xFF) << 8) | (b.get() << 16);
                    return v / 8388608f;
                }
                case 1:
                    return ((b.get() & 0xFF) - 128) / 128f;
                default:
                    return b.getShort() / 32768f;
            }
        }

        private void put(float v) throws IOException {
            // Con tamaño fijo, lo que sobre al final (unos milisegundos) se descarta.
            if (limit >= 0 && dataBytes >= limit) return;
            if (v > 1f) v = 1f;
            else if (v < -1f) v = -1f;
            int i = Math.round(v * 32767f);
            if (used + 2 > chunk.length) flushChunk();
            chunk[used++] = (byte) i;
            chunk[used++] = (byte) (i >> 8);
            dataBytes += 2;
        }

        private void flushChunk() throws IOException {
            out.write(chunk, 0, used);
            used = 0;
            if (limit >= 0) {
                // Que lo lea ya el reproductor.
                out.flush();
                live.advance(44 + dataBytes);
                // Con un segundo de audio ya puede empezar a sonar.
                if (dataBytes >= (long) rate * 4) live.ready();
            }
        }

        /** Falló: se cierra sin completar (quien lo esté leyendo recibirá el error). */
        void abort() {
            try {
                out.close();
            } catch (IOException ignored) {
                // Nada.
            }
        }

        void finish(int finalRate) throws IOException {
            if (!begun) begin(finalRate);
            flushChunk();
            if (limit >= 0) {
                // Si el decodificador dio un poco menos de lo previsto, se completa con silencio.
                byte[] zeros = new byte[64 * 1024];
                while (dataBytes < limit) {
                    int n = (int) Math.min(zeros.length, limit - dataBytes);
                    out.write(zeros, 0, n);
                    dataBytes += n;
                }
                out.close();
                live.advance(44 + dataBytes);
                return;
            }
            out.close();
            try (RandomAccessFile f = new RandomAccessFile(file, "rw")) {
                f.seek(0);
                f.write(header(finalRate > 0 ? finalRate : rate, dataBytes));
            }
        }
    }

    // ---------- de varios canales (5.1, 7.1...) a estéreo, si el decodificador no lo hizo

    static final class Downmix {

        private static final float C = 0.7071f;

        static float[][] gains(int channels, int mask) {
            int[] bits = new int[channels];
            if (mask != 0 && Integer.bitCount(mask) == channels) {
                int k = 0;
                for (int bit = 0; bit < 31 && k < channels; bit++) if ((mask & (1 << bit)) != 0) bits[k++] = 1 << bit;
            } else {
                int[] def;
                switch (channels) {
                    case 3:
                        def = new int[] { 0x4, 0x8, 0x10 };
                        break;
                    case 4:
                        def = new int[] { 0x4, 0x8, 0x40, 0x80 };
                        break;
                    case 5:
                        def = new int[] { 0x4, 0x8, 0x10, 0x40, 0x80 };
                        break;
                    case 6:
                        def = new int[] { 0x4, 0x8, 0x10, 0x20, 0x40, 0x80 };
                        break;
                    case 7:
                        def = new int[] { 0x4, 0x8, 0x10, 0x20, 0x400, 0x800, 0x1000 };
                        break;
                    default:
                        def = new int[] { 0x4, 0x8, 0x10, 0x20, 0x40, 0x80, 0x800, 0x1000 };
                }
                for (int i = 0; i < channels; i++) bits[i] = i < def.length ? def[i] : 0;
            }
            float[][] g = new float[channels][2];
            float sumL = 0;
            for (int i = 0; i < channels; i++) {
                int b = bits[i];
                float l;
                float r;
                switch (b) {
                    case 0x4: // delantero izquierdo
                    case 0x100:
                        l = 1;
                        r = 0;
                        break;
                    case 0x8: // delantero derecho
                    case 0x200:
                        l = 0;
                        r = 1;
                        break;
                    case 0x10: // centro
                    case 0x400:
                        l = C;
                        r = C;
                        break;
                    case 0x20: // subgrave: fuera
                        l = 0;
                        r = 0;
                        break;
                    case 0x40: // traseros y laterales
                    case 0x800:
                        l = C;
                        r = 0;
                        break;
                    case 0x80:
                    case 0x1000:
                        l = 0;
                        r = C;
                        break;
                    default: // canales de altura y otros: un poco a los dos lados
                        l = 0.5f;
                        r = 0.5f;
                }
                g[i][0] = l;
                g[i][1] = r;
                sumL += l;
            }
            // Que no sature al sumar canales, sin quedar demasiado bajo.
            float scale = sumL > 1.25f ? 1.25f / sumL : 1f;
            for (float[] p : g) {
                p[0] *= scale;
                p[1] *= scale;
            }
            return g;
        }
    }

    // ---------- AC-3 / E-AC-3 sin contenedor (.ac3, .ec3, .eac3)

    static final class RawDolby implements Feeder {

        private static final int[][] AC3_WORDS = {
            { 64, 64, 80, 80, 96, 96, 112, 112, 128, 128, 160, 160, 192, 192, 224, 224, 256, 256, 320, 320, 384, 384, 448, 448, 512, 512, 640, 640, 768, 768, 896, 896, 1024, 1024, 1152, 1152, 1280, 1280 },
            { 69, 70, 87, 88, 104, 105, 121, 122, 139, 140, 174, 175, 208, 209, 243, 244, 278, 279, 348, 349, 417, 418, 487, 488, 557, 558, 696, 697, 835, 836, 975, 976, 1114, 1115, 1253, 1254, 1393, 1394 },
            { 96, 96, 120, 120, 144, 144, 168, 168, 192, 192, 240, 240, 288, 288, 336, 336, 384, 384, 480, 480, 576, 576, 672, 672, 768, 768, 960, 960, 1152, 1152, 1344, 1344, 1536, 1536, 1728, 1728, 1920, 1920 },
        };
        private static final int[] RATES = { 48000, 44100, 32000 };
        private static final int[] RATES2 = { 24000, 22050, 16000 };
        private static final int[] ACMOD_CH = { 2, 1, 2, 3, 3, 4, 4, 5 };
        private static final int[] BLOCKS = { 1, 2, 3, 6 };

        private final BufferedInputStream in;
        String mime = MediaFormat.MIMETYPE_AUDIO_EAC3;
        int rate = 48000;
        int channels = 2;
        private long samples;
        private long pts;
        private byte[] pending;

        RawDolby(BufferedInputStream in) {
            this.in = in;
        }

        /** Lee la primera trama para saber qué es. */
        boolean probe() throws IOException {
            byte[] f = nextFrame();
            if (f == null) return false;
            pending = f;
            int bsid = (f[5] >> 3) & 0x1F;
            if (bsid <= 10) {
                mime = MediaFormat.MIMETYPE_AUDIO_AC3;
                rate = RATES[Math.min(2, (f[4] >> 6) & 3)];
                channels = ACMOD_CH[(f[6] >> 5) & 7];
            } else {
                mime = MediaFormat.MIMETYPE_AUDIO_EAC3;
                int fscod = (f[4] >> 6) & 3;
                rate = fscod == 3 ? RATES2[Math.min(2, (f[4] >> 4) & 3)] : RATES[fscod];
                channels = ACMOD_CH[(f[4] >> 1) & 7] + (f[4] & 1);
            }
            return true;
        }

        /** Una trama completa, empezando en la palabra de sincronía 0x0B77. */
        private byte[] nextFrame() throws IOException {
            int prev = -1;
            while (true) {
                int b = in.read();
                if (b < 0) return null;
                if (prev == 0x0B && b == 0x77) break;
                prev = b;
            }
            byte[] h = new byte[8];
            h[0] = 0x0B;
            h[1] = 0x77;
            if (readFully(h, 2, 6) < 6) return null;
            int bsid = (h[5] >> 3) & 0x1F;
            int size;
            if (bsid <= 10) {
                int fscod = (h[4] >> 6) & 3;
                int code = h[4] & 0x3F;
                if (fscod > 2 || code > 37) return nextFrame();
                size = AC3_WORDS[fscod][code] * 2;
            } else if (bsid <= 16) {
                size = ((((h[2] & 0x07) << 8) | (h[3] & 0xFF)) + 1) * 2;
            } else {
                return nextFrame();
            }
            if (size < 8) return nextFrame();
            byte[] frame = new byte[size];
            System.arraycopy(h, 0, frame, 0, 8);
            if (readFully(frame, 8, size - 8) < size - 8) return null;
            return frame;
        }

        private int readFully(byte[] b, int off, int len) throws IOException {
            int got = 0;
            while (got < len) {
                int n = in.read(b, off + got, len - got);
                if (n < 0) break;
                got += n;
            }
            return got;
        }

        private static boolean dependent(byte[] f) {
            int bsid = (f[5] >> 3) & 0x1F;
            return bsid > 10 && ((f[2] >> 6) & 3) == 1;
        }

        private int samplesOf(byte[] f) {
            int bsid = (f[5] >> 3) & 0x1F;
            if (bsid <= 10) return 1536;
            int fscod = (f[4] >> 6) & 3;
            return (fscod == 3 ? 6 : BLOCKS[(f[4] >> 4) & 3]) * 256;
        }

        @Override
        public int fill(ByteBuffer buf) throws IOException {
            byte[] first = pending != null ? pending : nextFrame();
            pending = null;
            if (first == null) return -1;
            // Una unidad = trama independiente + sus subtramas dependientes (canales extra).
            int n = 0;
            buf.put(first);
            n += first.length;
            while (true) {
                byte[] next = nextFrame();
                if (next == null) break;
                if (dependent(next) && buf.remaining() >= next.length) {
                    buf.put(next);
                    n += next.length;
                } else {
                    pending = next;
                    break;
                }
            }
            pts = samples * 1_000_000L / rate;
            samples += samplesOf(first);
            return n;
        }

        @Override
        public long ptsUs() {
            return pts;
        }

        @Override
        public void close() {
            try {
                in.close();
            } catch (IOException ignored) {
                // Nada.
            }
        }
    }
}
