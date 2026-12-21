package app.jjmusik.reproductor;

import java.io.Closeable;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;

/**
 * El archivo de una canción tal como lo espera el WebView de Android.
 *
 * Cuando la página pide un trozo ("Range: bytes=N-"), el WebView salta N bytes por su cuenta en el
 * flujo que recibe, y usa available() como tamaño TOTAL del archivo. Por eso el flujo empieza
 * siempre en el byte 0: si se entregara ya colocado en N, el salto se haría dos veces y toda
 * canción reanudada o adelantada más allá de la mitad se quedaría muda.
 */
final class SongStream extends InputStream {

    /** Para archivos que todavía se están escribiendo. */
    interface Gate {
        /** Espera a que haya datos en {@code pos}; devuelve hasta qué byte se puede leer ya. */
        long await(long pos) throws IOException;
    }

    private final FileChannel channel;
    private final long base;
    private final long total;
    /** Primer byte que ya no se entrega. */
    private final long stop;
    private final Gate gate;
    private final Closeable owner;
    private long pos = 0;

    /**
     * @param base  dónde empieza la canción dentro del archivo
     * @param total tamaño de la canción
     * @param end   último byte pedido (incluido)
     * @param gate  null si el archivo ya está completo
     */
    SongStream(FileChannel channel, long base, long total, long end, Gate gate, Closeable owner) {
        this.channel = channel;
        this.base = base;
        this.total = total;
        this.stop = Math.min(total, end + 1);
        this.gate = gate;
        this.owner = owner;
    }

    @Override
    public int read() throws IOException {
        byte[] one = new byte[1];
        int n = read(one, 0, 1);
        return n <= 0 ? -1 : one[0] & 0xFF;
    }

    @Override
    public int read(byte[] buf, int off, int len) throws IOException {
        if (len == 0) return 0;
        if (pos >= stop) return -1;
        long readable = gate == null ? stop : Math.min(stop, gate.await(pos));
        if (readable <= pos) return -1;
        int want = (int) Math.min(len, readable - pos);
        int n = channel.read(ByteBuffer.wrap(buf, off, want), base + pos);
        if (n <= 0) return -1;
        pos += n;
        return n;
    }

    /** Salta sin leer nada (ni esperar a lo que aún no se escribió). */
    @Override
    public long skip(long n) {
        long step = Math.max(0, Math.min(n, stop - pos));
        pos += step;
        return step;
    }

    /** Lo que falta hasta el final del archivo entero, no del trozo pedido. */
    @Override
    public int available() {
        return (int) Math.max(0, Math.min(Integer.MAX_VALUE, total - pos));
    }

    @Override
    public void close() throws IOException {
        owner.close();
    }
}
