package androidx.media3.decoder.ffmpeg;

import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.decoder.DecoderInputBuffer;
import androidx.media3.decoder.SimpleDecoderOutputBuffer;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.List;

/**
 * Puente de JJMusik con el decodificador FFmpeg de Media3 (libffmpegJNI). Está en este
 * paquete porque FfmpegAudioDecoder no es pública. Decodifica Dolby (AC-3, E-AC-3, Atmos
 * JOC), TrueHD, DTS y otros por software, sin depender de los códecs del teléfono.
 */
public final class JJFfmpeg {

    private JJFfmpeg() {}

    /** Recibe el audio decodificado (PCM de 16 bits intercalado). */
    public interface Sink {
        void pcm(ByteBuffer data, int channels, int sampleRate) throws Exception;
    }

    /** Da un bloque comprimido cada vez. */
    public interface Source {
        /** Copia el siguiente bloque en {@code buf}; devuelve su tamaño o -1 al terminar. */
        int fill(ByteBuffer buf) throws Exception;

        long ptsUs();
    }

    public static String normalize(String mime) {
        if (mime == null) return "";
        String m = mime.toLowerCase();
        if (m.contains("eac3") || m.contains("ec-3")) return "audio/eac3";
        if (m.contains("ac3") || m.contains("ac-3")) return "audio/ac3";
        if (m.contains("true-hd") || m.contains("truehd")) return "audio/true-hd";
        if (m.contains("dts")) return "audio/vnd.dts";
        return m;
    }

    public static boolean available(String mime) {
        try {
            return FfmpegLibrary.isAvailable() && FfmpegLibrary.supportsFormat(normalize(mime));
        } catch (Throwable e) {
            return false;
        }
    }

    public static String version() {
        try {
            return FfmpegLibrary.getVersion();
        } catch (Throwable e) {
            return null;
        }
    }

    /** Decodifica todo y devuelve el nombre del decodificador usado. */
    public static String decode(String mime, int channels, int sampleRate, List<byte[]> initData, Source source, Sink sink)
        throws Exception {
        Format format = new Format.Builder()
            .setSampleMimeType(normalize(mime))
            .setChannelCount(channels > 0 ? channels : 2)
            .setSampleRate(sampleRate > 0 ? sampleRate : 48000)
            .setInitializationData(initData)
            .build();
        FfmpegAudioDecoder dec = new FfmpegAudioDecoder(format, 16, 16, 16 * 1024, false);
        ByteBuffer scratch = ByteBuffer.allocateDirect(256 * 1024);
        boolean inputDone = false;
        boolean wrote = false;
        long idleSince = System.currentTimeMillis();
        try {
            while (true) {
                boolean progress = false;
                if (!inputDone) {
                    DecoderInputBuffer in = dec.dequeueInputBuffer();
                    if (in != null) {
                        scratch.clear();
                        int n = source.fill(scratch);
                        if (n < 0) {
                            in.setFlags(C.BUFFER_FLAG_END_OF_STREAM);
                            inputDone = true;
                        } else {
                            scratch.position(0);
                            scratch.limit(n);
                            in.ensureSpaceForWrite(n);
                            in.data.put(scratch);
                            in.timeUs = source.ptsUs();
                        }
                        in.flip();
                        dec.queueInputBuffer(in);
                        progress = true;
                    }
                }
                SimpleDecoderOutputBuffer out = dec.dequeueOutputBuffer();
                if (out != null) {
                    progress = true;
                    if (out.isEndOfStream()) {
                        out.release();
                        break;
                    }
                    if (out.data != null && out.data.remaining() > 0 && !out.shouldBeSkipped) {
                        sink.pcm(out.data.order(ByteOrder.nativeOrder()), dec.getChannelCount(), dec.getSampleRate());
                        wrote = true;
                    }
                    out.release();
                }
                if (progress) {
                    idleSince = System.currentTimeMillis();
                } else {
                    if (System.currentTimeMillis() - idleSince > 15000) throw new IllegalStateException("FFmpeg dejó de responder");
                    Thread.sleep(1);
                }
            }
        } finally {
            dec.release();
        }
        if (!wrote) throw new IllegalStateException("FFmpeg no devolvió audio");
        return dec.getName() + " (FFmpeg " + version() + ")";
    }
}
