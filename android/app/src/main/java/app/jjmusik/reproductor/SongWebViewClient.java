package app.jjmusik.reproductor;

import android.content.ContentResolver;
import android.content.res.AssetFileDescriptor;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import java.io.ByteArrayInputStream;
import java.io.FileInputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * Sirve al reproductor las canciones de las carpetas del teléfono sin copiarlas:
 * la página pide /_jjmusik_cancion/?u=content://... y aquí se lee el archivo
 * directamente de la carpeta, por trozos (Range), para poder adelantar y atrasar.
 */
public class SongWebViewClient extends BridgeWebViewClient {

    static final String PATH = "/_jjmusik_cancion/";
    private final Bridge bridge;

    public SongWebViewClient(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        String path = url.getPath();
        if (path != null && path.startsWith(PATH) && "localhost".equals(url.getHost())) {
            String cached = url.getQueryParameter("c");
            if (cached != null) return serveCached(cached, request.getRequestHeaders());
            return serve(url.getQueryParameter("u"), request.getRequestHeaders());
        }
        return super.shouldInterceptRequest(view, request);
    }

    /** Audio que DecoderPlugin decodificó a WAV (Dolby y otros formatos). */
    private WebResourceResponse serveCached(String name, Map<String, String> requestHeaders) {
        if (!name.matches("[A-Za-z0-9_-]+\\.wav")) return error(400, "Bad Request");
        java.io.File f = new java.io.File(DecoderPlugin.cacheDir(bridge.getContext()), name);
        DecoderPlugin.Live live = DecoderPlugin.LIVE.get(name);
        if (live != null && !live.done && !live.failed && live.total > 0) return serveLive(live, requestHeaders);
        if (!f.exists() && live != null && live.part.exists()) f = live.part;
        if (!f.exists()) return error(404, "Not Found");
        return serveUri(Uri.fromFile(f), "audio/wav", requestHeaders);
    }

    private WebResourceResponse serve(String raw, Map<String, String> requestHeaders) {
        if (raw == null || !raw.startsWith("content://")) return error(400, "Bad Request");
        return serveUri(Uri.parse(raw), null, requestHeaders);
    }

    private WebResourceResponse serveUri(Uri uri, String forcedMime, Map<String, String> requestHeaders) {
        ContentResolver cr = bridge.getContext().getContentResolver();
        try {
            AssetFileDescriptor afd = cr.openAssetFileDescriptor(uri, "r");
            if (afd == null) return error(404, "Not Found");
            long total = afd.getLength();
            if (total == AssetFileDescriptor.UNKNOWN_LENGTH) total = afd.getParcelFileDescriptor().getStatSize();
            String mime = forcedMime != null ? forcedMime : cr.getType(uri);
            if (mime == null || mime.isEmpty()) mime = "application/octet-stream";

            long start = 0;
            long end = total - 1;
            boolean partial = false;
            String range = requestHeaders.get("Range");
            if (range == null) range = requestHeaders.get("range");
            if (range != null && range.startsWith("bytes=") && total > 0) {
                String[] parts = range.substring(6).split("-", 2);
                try {
                    if (!parts[0].isEmpty()) start = Long.parseLong(parts[0].trim());
                    if (parts.length > 1 && !parts[1].trim().isEmpty()) end = Long.parseLong(parts[1].trim());
                    if (parts[0].isEmpty() && parts.length > 1) {
                        // "bytes=-500": los últimos 500 bytes.
                        start = Math.max(0, total - end);
                        end = total - 1;
                    }
                    partial = true;
                } catch (NumberFormatException ignored) {
                    // Rango raro: se manda el archivo entero.
                }
            }
            if (end >= total) end = total - 1;
            if (start > end || start < 0) {
                afd.close();
                Map<String, String> h = new HashMap<>();
                h.put("Content-Range", "bytes */" + total);
                return new WebResourceResponse(mime, null, 416, "Range Not Satisfiable", h, new ByteArrayInputStream(new byte[0]));
            }

            FileInputStream in = afd.createInputStream();
            in.getChannel().position(afd.getStartOffset() + start);
            long length = end - start + 1;

            Map<String, String> headers = new HashMap<>();
            headers.put("Accept-Ranges", "bytes");
            headers.put("Content-Length", String.valueOf(length));
            headers.put("Cache-Control", "no-store");
            if (partial) headers.put("Content-Range", "bytes " + start + "-" + end + "/" + total);
            return new WebResourceResponse(
                mime,
                null,
                partial ? 206 : 200,
                partial ? "Partial Content" : "OK",
                headers,
                new Limited(in, length, afd)
            );
        } catch (SecurityException e) {
            return error(403, "Forbidden");
        } catch (Exception e) {
            return error(404, "Not Found");
        }
    }

    /** Rango pedido ("bytes=a-b") dentro de un archivo de {@code total} bytes: {inicio, fin, parcial}. */
    private static long[] range(Map<String, String> requestHeaders, long total) {
        long start = 0;
        long end = total - 1;
        long partial = 0;
        String range = requestHeaders.get("Range");
        if (range == null) range = requestHeaders.get("range");
        if (range != null && range.startsWith("bytes=") && total > 0) {
            String[] parts = range.substring(6).split("-", 2);
            try {
                if (!parts[0].isEmpty()) start = Long.parseLong(parts[0].trim());
                if (parts.length > 1 && !parts[1].trim().isEmpty()) end = Long.parseLong(parts[1].trim());
                if (parts[0].isEmpty() && parts.length > 1) {
                    start = Math.max(0, total - end);
                    end = total - 1;
                }
                partial = 1;
            } catch (NumberFormatException ignored) {
                // Rango raro: se manda el archivo entero.
            }
        }
        if (end >= total) end = total - 1;
        return new long[] { start, end, partial };
    }

    /**
     * Un WAV que DecoderPlugin aún está escribiendo: ya se conoce su tamaño final, así que se
     * contesta como si estuviera completo y, al leer, se espera lo que todavía no se escribió.
     */
    private WebResourceResponse serveLive(DecoderPlugin.Live live, Map<String, String> requestHeaders) {
        long total = live.total;
        long[] r = range(requestHeaders, total);
        long start = r[0];
        long end = r[1];
        boolean partial = r[2] == 1;
        if (start > end || start < 0) {
            Map<String, String> h = new HashMap<>();
            h.put("Content-Range", "bytes */" + total);
            return new WebResourceResponse("audio/wav", null, 416, "Range Not Satisfiable", h, new ByteArrayInputStream(new byte[0]));
        }
        try {
            java.io.RandomAccessFile raf = new java.io.RandomAccessFile(live.part, "r");
            long length = end - start + 1;
            Map<String, String> headers = new HashMap<>();
            headers.put("Accept-Ranges", "bytes");
            headers.put("Content-Length", String.valueOf(length));
            headers.put("Cache-Control", "no-store");
            if (partial) headers.put("Content-Range", "bytes " + start + "-" + end + "/" + total);
            return new WebResourceResponse(
                "audio/wav",
                null,
                partial ? 206 : 200,
                partial ? "Partial Content" : "OK",
                headers,
                new Growing(live, raf, start, length)
            );
        } catch (Exception e) {
            return error(404, "Not Found");
        }
    }

    /** Lee de un archivo que todavía crece; si se adelanta a lo escrito, espera. */
    private static final class Growing extends InputStream {

        private final DecoderPlugin.Live live;
        private final java.io.RandomAccessFile raf;
        private long pos;
        private long left;

        Growing(DecoderPlugin.Live live, java.io.RandomAccessFile raf, long start, long length) {
            this.live = live;
            this.raf = raf;
            this.pos = start;
            this.left = length;
        }

        @Override
        public int read() throws IOException {
            byte[] one = new byte[1];
            int n = read(one, 0, 1);
            return n <= 0 ? -1 : one[0] & 0xFF;
        }

        @Override
        public int read(byte[] buf, int off, int len) throws IOException {
            if (left <= 0) return -1;
            if (len == 0) return 0;
            long waited = 0;
            synchronized (live.lock) {
                while (pos >= live.written && !live.done && !live.failed) {
                    if (waited > 30000) throw new IOException("La conversión se detuvo");
                    try {
                        live.lock.wait(250);
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                        throw new IOException("Interrumpido");
                    }
                    waited += 250;
                }
            }
            if (live.failed) throw new IOException("La conversión falló");
            long avail = live.written - pos;
            if (avail <= 0) return -1;
            int want = (int) Math.min(len, Math.min(left, avail));
            raf.seek(pos);
            int n = raf.read(buf, off, want);
            if (n <= 0) return -1;
            pos += n;
            left -= n;
            return n;
        }

        @Override
        public int available() {
            return (int) Math.max(0, Math.min(Integer.MAX_VALUE, Math.min(left, live.written - pos)));
        }

        @Override
        public void close() throws IOException {
            raf.close();
        }
    }

    private static WebResourceResponse error(int code, String reason) {
        return new WebResourceResponse("text/plain", "UTF-8", code, reason, new HashMap<>(), new ByteArrayInputStream(new byte[0]));
    }

    /** Lee como mucho {@code left} bytes y cierra el archivo al terminar. */
    private static final class Limited extends FilterInputStream {

        private long left;
        private final AssetFileDescriptor afd;

        Limited(InputStream in, long length, AssetFileDescriptor afd) {
            super(in);
            this.left = length;
            this.afd = afd;
        }

        @Override
        public int read() throws IOException {
            if (left <= 0) return -1;
            int b = super.read();
            if (b >= 0) left--;
            return b;
        }

        @Override
        public int read(byte[] buf, int off, int len) throws IOException {
            if (left <= 0) return -1;
            int n = super.read(buf, off, (int) Math.min(len, left));
            if (n > 0) left -= n;
            return n;
        }

        @Override
        public int available() throws IOException {
            return (int) Math.min(Integer.MAX_VALUE, Math.min(left, super.available()));
        }

        @Override
        public void close() throws IOException {
            super.close();
            afd.close();
        }
    }
}
