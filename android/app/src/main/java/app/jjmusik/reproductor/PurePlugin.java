package app.jjmusik.reproductor;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioDeviceInfo;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioMixerAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Locale;

/**
 * Modo bit-perfect: la página manda (abrir, play, pausa, saltar) y PurePlayer toca.
 * Avisa con el evento «state», que lleva el id de la canción para no confundir la vieja con la nueva.
 */
@androidx.media3.common.util.UnstableApi
@CapacitorPlugin(name = "Pure")
public class PurePlugin extends Plugin implements PurePlayer.Listener {

    private final Handler main = new Handler(Looper.getMainLooper());
    private PurePlayer player;
    private AudioManager am;
    private AudioFocusRequest focus;
    /** Otra app interrumpió (una llamada): al terminar se sigue. */
    private boolean resumeAfter = false;
    private BroadcastReceiver unplugged;

    @Override
    public void load() {
        super.load();
        am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(PurePlayer.MUSIC)
            .setOnAudioFocusChangeListener(this::focusChanged, main)
            .build();
        unplugged = new BroadcastReceiver() {
            @Override
            public void onReceive(Context c, Intent i) {
                // Se desconectó el DAC o los audífonos: que no salga de golpe por la bocina.
                if (player != null) player.pausePlay();
            }
        };
        ContextCompat.registerReceiver(getContext(), unplugged, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    private void focusChanged(int change) {
        if (player == null) return;
        if (change == AudioManager.AUDIOFOCUS_GAIN) {
            if (resumeAfter) player.play();
            resumeAfter = false;
        } else if (change == AudioManager.AUDIOFOCUS_LOSS) {
            resumeAfter = false;
            player.pausePlay();
        } else if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            resumeAfter = player.isPlaying();
            player.pausePlay();
        }
        // Un aviso cortito (CAN_DUCK) no toca nada: bajar el volumen dejaría de ser bit-perfect.
    }

    // ---------- qué puede este teléfono

    static String name(AudioFormat f) {
        String b;
        switch (f.getEncoding()) {
            case AudioFormat.ENCODING_PCM_16BIT:
                b = "16";
                break;
            case AudioFormat.ENCODING_PCM_24BIT_PACKED:
                b = "24";
                break;
            case AudioFormat.ENCODING_PCM_32BIT:
                b = "32";
                break;
            default:
                b = "32f";
        }
        return String.format(Locale.US, "%d/%s", f.getSampleRate(), b);
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        r.put("sdk", Build.VERSION.SDK_INT);
        AudioDeviceInfo dac = PurePlayer.usb(am);
        r.put("dac", dac == null ? null : String.valueOf(dac.getProductName()));
        JSArray formats = new JSArray();
        if (dac != null && Build.VERSION.SDK_INT >= 34) {
            for (AudioMixerAttributes a : am.getSupportedMixerAttributes(dac)) {
                if (a.getMixerBehavior() == AudioMixerAttributes.MIXER_BEHAVIOR_BIT_PERFECT) formats.put(name(a.getFormat()));
            }
        }
        r.put("formats", formats);
        call.resolve(r);
    }

    // ---------- órdenes

    @PluginMethod
    public void open(PluginCall call) {
        String uri = call.getString("uri", "");
        if (uri == null || !uri.startsWith("content://")) {
            call.reject("Canción no válida");
            return;
        }
        long id = call.getData().optLong("id");
        double at = call.getData().optDouble("at", 0);
        boolean play = Boolean.TRUE.equals(call.getBoolean("play", false));
        int bits = call.getData().optInt("bits", 16);
        main.post(() -> {
            if (player != null) player.quit();
            resumeAfter = false;
            if (play) am.requestAudioFocus(focus);
            player = new PurePlayer(getContext(), id, Uri.parse(uri), bits, (long) (at * 1e6), play, this);
            player.start();
            call.resolve();
        });
    }

    @PluginMethod
    public void play(PluginCall call) {
        main.post(() -> {
            if (player != null && am.requestAudioFocus(focus) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED) player.play();
            call.resolve();
        });
    }

    @PluginMethod
    public void pause(PluginCall call) {
        main.post(() -> {
            resumeAfter = false;
            if (player != null) player.pausePlay();
            call.resolve();
        });
    }

    @PluginMethod
    public void seek(PluginCall call) {
        double t = call.getData().optDouble("t", 0);
        main.post(() -> {
            if (player != null) player.seek(t);
            call.resolve();
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        main.post(() -> {
            close();
            call.resolve();
        });
    }

    private void close() {
        if (player != null) player.quit();
        player = null;
        resumeAfter = false;
        am.abandonAudioFocusRequest(focus);
        PurePlayer.release(getContext());
    }

    // ---------- avisos

    @Override
    public void on(PurePlayer p, String kind, String detail) {
        JSObject r = new JSObject();
        r.put("id", p.id);
        r.put("kind", kind);
        r.put("detail", detail);
        r.put("pos", "ended".equals(kind) ? p.duration : p.position());
        r.put("duration", p.duration);
        r.put("rate", p.rate);
        r.put("bits", p.encoding == 0 ? 0 : p.encoding == AudioFormat.ENCODING_PCM_16BIT ? 16 : p.encoding == AudioFormat.ENCODING_PCM_24BIT_PACKED || p.encoding == AudioFormat.ENCODING_PCM_FLOAT ? 24 : 32);
        r.put("perfect", p.bitPerfect);
        r.put("why", p.why);
        r.put("device", p.deviceName);
        notifyListeners("state", r);
    }

    @Override
    protected void handleOnDestroy() {
        close();
        try {
            getContext().unregisterReceiver(unplugged);
        } catch (IllegalArgumentException ignored) {
            // No estaba puesto.
        }
        super.handleOnDestroy();
    }
}
