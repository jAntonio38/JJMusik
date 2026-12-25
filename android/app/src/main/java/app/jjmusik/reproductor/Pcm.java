package app.jjmusik.reproductor;

import android.media.AudioFormat;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/**
 * Cambia el «envase» de las muestras sin tocar su valor: 16 bits dentro de 24 o 32, o los 24 bits
 * que el decodificador entrega en coma flotante (que los guarda exactos) de vuelta a enteros.
 */
final class Pcm {

    private Pcm() {}

    static int bytes(int encoding) {
        switch (encoding) {
            case AudioFormat.ENCODING_PCM_16BIT:
                return 2;
            case AudioFormat.ENCODING_PCM_24BIT_PACKED:
                return 3;
            case AudioFormat.ENCODING_PCM_32BIT:
            case AudioFormat.ENCODING_PCM_FLOAT:
                return 4;
            default:
                throw new IllegalArgumentException("Formato de muestras no soportado: " + encoding);
        }
    }

    /** ¿Caben todos los bits del original en este envase? */
    static boolean fits(int encoding, int bits) {
        switch (encoding) {
            case AudioFormat.ENCODING_PCM_16BIT:
                return bits <= 16;
            case AudioFormat.ENCODING_PCM_24BIT_PACKED:
            case AudioFormat.ENCODING_PCM_FLOAT:
                return bits <= 24;
            case AudioFormat.ENCODING_PCM_32BIT:
                return bits <= 32;
            default:
                return false;
        }
    }

    /** Lee una muestra como entero de 32 bits alineado arriba. */
    private static int read(ByteBuffer in, int encoding) {
        switch (encoding) {
            case AudioFormat.ENCODING_PCM_16BIT:
                return in.getShort() << 16;
            case AudioFormat.ENCODING_PCM_24BIT_PACKED: {
                int a = in.get() & 0xFF;
                int b = in.get() & 0xFF;
                return (a << 8) | (b << 16) | (in.get() << 24);
            }
            case AudioFormat.ENCODING_PCM_32BIT:
                return in.getInt();
            default: {
                // Coma flotante de 32 bits: 24 bits exactos.
                long v = Math.round((double) in.getFloat() * 8388608.0);
                return (int) Math.max(-8388608, Math.min(8388607, v)) << 8;
            }
        }
    }

    private static void write(ByteBuffer out, int encoding, int v) {
        switch (encoding) {
            case AudioFormat.ENCODING_PCM_16BIT:
                out.putShort((short) (v >> 16));
                break;
            case AudioFormat.ENCODING_PCM_24BIT_PACKED:
                out.put((byte) (v >> 8));
                out.put((byte) (v >> 16));
                out.put((byte) (v >> 24));
                break;
            case AudioFormat.ENCODING_PCM_32BIT:
                out.putInt(v);
                break;
            default:
                out.putFloat((float) ((v >> 8) / 8388608.0));
        }
    }

    /** Pasa {@code in} (mono o estéreo) a estéreo en el formato de salida. Devuelve un búfer listo para leer. */
    static ByteBuffer stereo(ByteBuffer in, int inEncoding, int channels, int outEncoding, ByteBuffer reuse) {
        in.order(ByteOrder.LITTLE_ENDIAN);
        int frames = in.remaining() / (bytes(inEncoding) * channels);
        int size = frames * 2 * bytes(outEncoding);
        ByteBuffer out = reuse != null && reuse.capacity() >= size ? reuse : ByteBuffer.allocateDirect(size).order(ByteOrder.LITTLE_ENDIAN);
        out.clear();
        if (channels == 2 && inEncoding == outEncoding) {
            ByteBuffer src = in.duplicate();
            src.limit(src.position() + frames * 2 * bytes(inEncoding));
            out.put(src);
        } else {
            for (int f = 0; f < frames; f++) {
                int l = read(in, inEncoding);
                int r = channels == 1 ? l : read(in, inEncoding);
                write(out, outEncoding, l);
                write(out, outEncoding, r);
            }
        }
        out.flip();
        return out;
    }
}
