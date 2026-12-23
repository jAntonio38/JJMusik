package app.jjmusik.reproductor;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import androidx.annotation.OptIn;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.HttpDataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.RenderersFactory;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;

/**
 * La emisora de la alarma. Usa ExoPlayer: el reproductor básico de Android se atora con muchas
 * radios en vivo, que no tienen principio ni final ni dejan saltar a otro punto.
 *
 * Si no conecta, sigue intentando un rato: al despertar el teléfono, internet puede tardar.
 */
@OptIn(markerClass = UnstableApi.class)
final class AlarmRadio {

    interface Listener {
        /** Ya hay sonido listo para oírse. */
        void onLive();

        /** Se cortó después de sonar. */
        void onLost();

        /** Un intento falló; `why` lo explica para el registro. */
        void onFailed(String why);
    }

    private static final long RETRY_MS = 4_000;
    /** Un intento que ni conecta ni falla. */
    private static final long STUCK_MS = 15_000;
    private static final long STALL_MS = 8_000;
    /** Después de este rato se queda con el tono. */
    private static final long GIVE_UP_MS = 5 * 60_000L;

    /** Solo lo cambian las pruebas (allí no hay altavoz). */
    static RenderersFactory renderers = null;

    private final Context context;
    private final String url;
    private final String agent;
    private final Listener listener;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final long deadline;
    private ExoPlayer player;
    private boolean live;
    private boolean hls;
    private boolean closed;

    private final Runnable connect = this::connect;
    private final Runnable stuck = () -> failed("sin respuesta");

    AlarmRadio(Context context, String url, String agent, Listener listener) {
        this.context = context;
        this.url = url;
        this.agent = agent;
        this.listener = listener;
        deadline = android.os.SystemClock.elapsedRealtime() + GIVE_UP_MS;
    }

    static ExoPlayer build(Context context, String agent) {
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(8_000)
            .setReadTimeoutMs(10_000);
        // El mismo nombre que usa la radio de la app: algunas emisoras rechazan los desconocidos.
        if (agent != null && !agent.isEmpty()) http.setUserAgent(agent);
        return new ExoPlayer.Builder(context, renderers != null ? renderers : new DefaultRenderersFactory(context))
            .setMediaSourceFactory(new DefaultMediaSourceFactory(context).setDataSourceFactory(http))
            // Empieza en cuanto hay algo que oír.
            .setLoadControl(new DefaultLoadControl.Builder().setBufferDurationsMs(15_000, 50_000, 1_000, 2_500).build())
            .setAudioAttributes(new AudioAttributes.Builder().setUsage(C.USAGE_ALARM).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), false)
            .build();
    }

    void connect() {
        if (closed) return;
        drop();
        final ExoPlayer p = build(context, agent);
        player = p;
        p.addListener(new Player.Listener() {
            @Override
            public void onPlaybackStateChanged(int state) {
                if (player != p) return;
                main.removeCallbacks(stuck);
                if (state == Player.STATE_READY && !live) {
                    live = true;
                    listener.onLive();
                } else if (state == Player.STATE_BUFFERING) {
                    main.postDelayed(stuck, live ? STALL_MS : STUCK_MS);
                } else if (state == Player.STATE_ENDED) {
                    // Una emisora no termina: si lo hace, se cayó.
                    failed("la emisora se cortó");
                }
            }

            @Override
            public void onPlayerError(PlaybackException e) {
                if (player != p) return;
                // No es audio directo: puede ser una lista HLS sin la terminación habitual.
                if (e.errorCode == PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED) hls = !hls;
                failed(explain(e));
            }
        });
        MediaItem.Builder item = new MediaItem.Builder().setUri(url);
        if (hls) item.setMimeType(MimeTypes.APPLICATION_M3U8);
        p.setMediaItem(item.build());
        p.setVolume(0f);
        p.setPlayWhenReady(true);
        main.postDelayed(stuck, STUCK_MS);
        p.prepare();
    }

    private void failed(String why) {
        if (closed) return;
        boolean was = live;
        drop();
        listener.onFailed(why);
        if (was) listener.onLost();
        if (!closed && android.os.SystemClock.elapsedRealtime() < deadline) main.postDelayed(connect, RETRY_MS);
    }

    static String explain(PlaybackException e) {
        StringBuilder s = new StringBuilder(e.getErrorCodeName().replace("ERROR_CODE_", ""));
        for (Throwable t = e.getCause(); t != null; t = t.getCause()) {
            if (t instanceof HttpDataSource.InvalidResponseCodeException) {
                return s + " " + ((HttpDataSource.InvalidResponseCodeException) t).responseCode;
            }
            if (t.getCause() == null) s.append(' ').append(t.getClass().getSimpleName());
        }
        return s.toString();
    }

    void setVolume(float v) {
        if (player != null) player.setVolume(v);
    }

    private void drop() {
        main.removeCallbacks(stuck);
        main.removeCallbacks(connect);
        live = false;
        ExoPlayer p = player;
        player = null;
        if (p != null) p.release();
    }

    void close() {
        closed = true;
        drop();
    }
}
