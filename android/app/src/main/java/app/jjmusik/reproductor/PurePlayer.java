package app.jjmusik.reproductor;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioDeviceInfo;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioMixerAttributes;
import android.media.AudioTrack;
import android.media.MediaCodec;
import android.media.MediaFormat;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import androidx.annotation.RequiresApi;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.MediaExtractorCompat;
import java.nio.ByteBuffer;
import java.util.List;

/**
 * Reproduce una canción sin pasar por el motor de la página: decodifica con Android y escribe en la
 * salida a la frecuencia y los bits del archivo. Con un DAC USB que lo admita (Android 14 o más) le
 * pide al sistema que no mezcle ni cambie nada: eso es «bit-perfect».
 *
 * Un hilo por canción. Los avisos llegan desde ese hilo.
 */
@UnstableApi
final class PurePlayer extends Thread {

    interface Listener {
        /** kind: loaded, playing, tick (una vez por segundo), paused, seeked, ended, error. */
        void on(PurePlayer p, String kind, String detail);
    }

    static final AudioAttributes MUSIC = new AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
        .build();

    final long id;
    private final Context ctx;
    private final Uri uri;
    private final int bits;
    private final Listener listener;
    private final Object lock = new Object();

    // Órdenes (con lock)
    private boolean playing;
    private boolean quit;
    private long seekUs = -1;

    // Estado que se puede preguntar desde fuera
    volatile double duration;
    volatile int rate;
    volatile int encoding;
    volatile boolean bitPerfect;
    /** Por qué no es bit-perfect; vacío si lo es. */
    volatile String why = "";
    volatile String deviceName = "";
    private volatile long baseUs;
    private volatile AudioTrack track;
    /** El decodificador de este teléfono recortó bits del original. */
    private boolean lossy;
    private volatile long lastPosUs;

    /** Para las pruebas: ve justo lo que se manda a la salida. */
    interface Tap {
        void sent(ByteBuffer pcm, int bytes);
    }

    volatile Tap tap;

    PurePlayer(Context ctx, long id, Uri uri, int bits, long startUs, boolean play, Listener listener) {
        super("jjmusik-puro");
        this.ctx = ctx.getApplicationContext();
        this.id = id;
        this.uri = uri;
        this.bits = bits <= 0 ? 16 : bits;
        this.playing = play;
        this.seekUs = Math.max(0, startUs);
        this.lastPosUs = this.seekUs;
        this.listener = listener;
    }

    // ---------- órdenes

    void play() {
        synchronized (lock) {
            playing = true;
            lock.notifyAll();
        }
    }

    void pausePlay() {
        synchronized (lock) {
            playing = false;
            lock.notifyAll();
        }
        // Se calla al instante, sin esperar a que se vacíe lo ya escrito.
        AudioTrack t = track;
        if (t != null) {
            try {
                t.pause();
            } catch (IllegalStateException ignored) {
                // Ya se había soltado.
            }
        }
    }

    void seek(double secs) {
        synchronized (lock) {
            seekUs = Math.max(0, (long) (secs * 1e6));
            lastPosUs = seekUs;
            lock.notifyAll();
        }
        AudioTrack t = track;
        if (t != null) {
            try {
                t.pause();
            } catch (IllegalStateException ignored) {
                // Ya se había soltado.
            }
        }
    }

    void quit() {
        synchronized (lock) {
            quit = true;
            lock.notifyAll();
        }
        AudioTrack t = track;
        if (t != null) {
            try {
                t.pause();
            } catch (IllegalStateException ignored) {
                // Ya se había soltado.
            }
        }
    }

    boolean isPlaying() {
        synchronized (lock) {
            return playing && !quit;
        }
    }

    /** Segundo de la canción que está saliendo ahora. */
    double position() {
        synchronized (lock) {
            if (seekUs >= 0) return seekUs / 1e6;
        }
        AudioTrack t = track;
        if (t != null && rate > 0) {
            try {
                long head = t.getPlaybackHeadPosition() & 0xFFFFFFFFL;
                lastPosUs = baseUs + head * 1_000_000L / rate;
            } catch (IllegalStateException ignored) {
                // Se queda con la última conocida.
            }
        }
        return lastPosUs / 1e6;
    }

    // ---------- la salida

    /** Entre lo que el DAC acepta sin tocar, el que lleva la canción entera con el envase más ajustado. */
    @RequiresApi(34)
    static AudioMixerAttributes choose(List<AudioMixerAttributes> all, int rate, int bits) {
        AudioMixerAttributes best = null;
        for (AudioMixerAttributes a : all) {
            AudioFormat f = a.getFormat();
            if (a.getMixerBehavior() != AudioMixerAttributes.MIXER_BEHAVIOR_BIT_PERFECT) continue;
            if (f.getSampleRate() != rate || f.getChannelCount() != 2 || !Pcm.fits(f.getEncoding(), bits)) continue;
            if (best == null || Pcm.bytes(f.getEncoding()) < Pcm.bytes(best.getFormat().getEncoding())) best = a;
        }
        return best;
    }

    static AudioDeviceInfo usb(AudioManager am) {
        for (AudioDeviceInfo d : am.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
            int t = d.getType();
            if (t == AudioDeviceInfo.TYPE_USB_DEVICE || t == AudioDeviceInfo.TYPE_USB_HEADSET || t == AudioDeviceInfo.TYPE_USB_ACCESSORY) return d;
        }
        return null;
    }

    private AudioTrack build(int rate) {
        AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
        AudioDeviceInfo dac = usb(am);
        int enc = bits > 16 ? AudioFormat.ENCODING_PCM_FLOAT : AudioFormat.ENCODING_PCM_16BIT;
        AudioMixerAttributes want = null;
        if (dac == null) why = "sin-dac";
        else {
            deviceName = String.valueOf(dac.getProductName());
            if (Build.VERSION.SDK_INT < 34) why = "android";
            else {
                want = choose(am.getSupportedMixerAttributes(dac), rate, bits);
                if (want == null) why = "formato";
                else if (!am.setPreferredMixerAttributes(MUSIC, dac, want)) {
                    want = null;
                    why = "rechazado";
                } else enc = want.getFormat().getEncoding();
            }
        }
        AudioFormat f = new AudioFormat.Builder().setSampleRate(rate).setEncoding(enc).setChannelMask(AudioFormat.CHANNEL_OUT_STEREO).build();
        int frame = Pcm.bytes(enc) * 2;
        int min = AudioTrack.getMinBufferSize(rate, AudioFormat.CHANNEL_OUT_STEREO, enc);
        // Medio segundo de reserva: aguanta con la pantalla apagada sin cortes.
        int size = Math.max(min > 0 ? min * 2 : 0, rate / 2 * frame);
        AudioTrack t = new AudioTrack.Builder().setAudioAttributes(MUSIC).setAudioFormat(f).setBufferSizeInBytes(size).setTransferMode(AudioTrack.MODE_STREAM).build();
        if (dac != null) t.setPreferredDevice(dac);
        this.rate = rate;
        this.encoding = enc;
        // Solo se dice que lo es si Android lo confirma.
        if (want != null && Build.VERSION.SDK_INT >= 34) {
            bitPerfect = want.equals(am.getPreferredMixerAttributes(MUSIC, dac));
            why = bitPerfect ? "" : "rechazado";
        }
        if (lossy && bitPerfect) {
            bitPerfect = false;
            why = "decodificador";
        }
        return t;
    }

    static void release(Context c) {
        if (Build.VERSION.SDK_INT < 34) return;
        AudioManager am = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
        AudioDeviceInfo dac = usb(am);
        if (dac != null) am.clearPreferredMixerAttributes(MUSIC, dac);
    }

    // ---------- el hilo

    @Override
    public void run() {
        // El lector de Android entrega los FLAC ya convertidos a 16 bits, aunque sean de 24. Este no.
        MediaExtractorCompat ex = new MediaExtractorCompat(ctx);
        MediaCodec codec = null;
        AudioTrack out = null;
        PowerManager.WakeLock awake = null;
        try {
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_AUDIO);
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            awake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "jjmusik:puro");
            awake.setReferenceCounted(false);

            ex.setDataSource(uri, 0);
            MediaFormat fmt = null;
            for (int i = 0; i < ex.getTrackCount() && fmt == null; i++) {
                MediaFormat f = ex.getTrackFormat(i);
                String m = f.getString(MediaFormat.KEY_MIME);
                if (m != null && m.startsWith("audio/")) {
                    ex.selectTrack(i);
                    fmt = f;
                }
            }
            if (fmt == null) throw new Exception("sin audio");
            String mime = fmt.getString(MediaFormat.KEY_MIME);
            if (fmt.containsKey(MediaFormat.KEY_DURATION)) duration = fmt.getLong(MediaFormat.KEY_DURATION) / 1e6;
            int rawEnc = fmt.containsKey(MediaFormat.KEY_PCM_ENCODING) ? fmt.getInteger(MediaFormat.KEY_PCM_ENCODING) : AudioFormat.ENCODING_PCM_16BIT;
            fmt.setInteger(MediaFormat.KEY_PCM_ENCODING, bits > 16 ? AudioFormat.ENCODING_PCM_FLOAT : AudioFormat.ENCODING_PCM_16BIT);
            // WAV y similares ya vienen sin comprimir: se usan tal cual, sin decodificador.
            boolean raw = MediaFormat.MIMETYPE_AUDIO_RAW.equals(mime);
            if (!raw) {
                codec = MediaCodec.createDecoderByType(mime);
                codec.configure(fmt, null, null, 0);
                codec.start();
            }

            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            ByteBuffer pcm = null;
            int channels = fmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
            int srcEnc = rawEnc;
            ByteBuffer plain = raw ? ByteBuffer.allocateDirect(256 * 1024) : null;
            boolean fed = false;
            // Al acabarse un FLAC, el lector entrega su último trozo una y otra vez: ahí, si el tiempo no
            // avanza, la canción terminó. (En OGG es normal: varios trozos comparten el mismo instante.)
            boolean strict = raw || MediaFormat.MIMETYPE_AUDIO_FLAC.equals(mime);
            boolean more = true;
            long fedUs = Long.MIN_VALUE;
            boolean loaded = false;
            boolean announced = false;
            long skipToUs = 0;
            long written = 0;
            boolean fresh = true;
            long ticked = 0;

            while (true) {
                long jump;
                boolean go;
                synchronized (lock) {
                    // En pausa no se gasta nada, salvo que falte preparar la salida o haya que saltar.
                    while (!quit && !playing && seekUs < 0 && loaded) {
                        if (awake.isHeld()) awake.release();
                        if (announced) {
                            announced = false;
                            if (out != null) out.pause();
                            listener.on(this, "paused", "");
                        }
                        lock.wait();
                    }
                    if (quit) break;
                    jump = seekUs;
                    go = playing;
                }
                if (go && !awake.isHeld()) awake.acquire(6 * 3600_000L);
                if (jump >= 0) {
                    ex.seekTo(jump, MediaExtractorCompat.SEEK_TO_PREVIOUS_SYNC);
                    if (!fresh && codec != null) codec.flush();
                    fresh = false;
                    fed = false;
                    more = true;
                    fedUs = Long.MIN_VALUE;
                    skipToUs = jump;
                    written = 0;
                    if (out != null) {
                        out.pause();
                        out.flush();
                    }
                    baseUs = jump;
                    synchronized (lock) {
                        // Si entretanto pidieron otro salto, se atiende en la vuelta siguiente.
                        if (seekUs == jump) seekUs = -1;
                        lastPosUs = jump;
                    }
                    if (loaded) listener.on(this, "seeked", "");
                    announced = false;
                }

                // Dar de comer al decodificador
                while (!fed && !raw) {
                    int i = codec.dequeueInputBuffer(0);
                    if (i < 0) break;
                    long at = ex.getSampleTime();
                    if ((strict && at <= fedUs) || ex.getSampleTrackIndex() < 0) more = false;
                    int n = more ? ex.readSampleData(codec.getInputBuffer(i), 0) : -1;
                    if (n < 0) {
                        codec.queueInputBuffer(i, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                        fed = true;
                    } else {
                        fedUs = at;
                        codec.queueInputBuffer(i, 0, n, at, 0);
                        more = ex.advance();
                    }
                }

                int o;
                if (raw) {
                    plain.clear();
                    long at = ex.getSampleTime();
                    if ((strict && at <= fedUs) || ex.getSampleTrackIndex() < 0) more = false;
                    int n = more ? ex.readSampleData(plain, 0) : -1;
                    fedUs = at;
                    info.set(0, Math.max(0, n), at, n < 0 ? MediaCodec.BUFFER_FLAG_END_OF_STREAM : 0);
                    if (n >= 0) more = ex.advance();
                    o = 0;
                } else o = codec.dequeueOutputBuffer(info, 10_000);
                if (o == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED || (o >= 0 && out == null)) {
                    MediaFormat f = raw ? fmt : codec.getOutputFormat();
                    channels = f.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                    if (!raw) srcEnc = f.containsKey(MediaFormat.KEY_PCM_ENCODING) ? f.getInteger(MediaFormat.KEY_PCM_ENCODING) : AudioFormat.ENCODING_PCM_16BIT;
                    if (channels > 2) throw new Exception("canales");
                    int r = f.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                    lossy = bits > 16 && !Pcm.fits(srcEnc, bits);
                    if (out == null || r != rate) {
                        if (out != null) out.release();
                        track = out = build(r);
                    }
                    if (!loaded) {
                        loaded = true;
                        listener.on(this, "loaded", "");
                    }
                }
                if (o < 0) continue;
                ByteBuffer b = raw ? plain : codec.getOutputBuffer(o);
                if (info.size > 0 && b != null) {
                    b.position(info.offset);
                    b.limit(info.offset + info.size);
                    int frame = Pcm.bytes(srcEnc) * channels;
                    // El archivo salta al bloque anterior: lo que sobra hasta el punto pedido no se oye.
                    long early = Math.round((skipToUs - info.presentationTimeUs) * (double) rate / 1e6);
                    if (early > 0) b.position(b.position() + (int) Math.min(b.remaining(), early * frame));
                    if (b.remaining() > 0) {
                        if (written == 0) baseUs = info.presentationTimeUs + (b.position() - info.offset) / frame * 1_000_000L / rate;
                        pcm = Pcm.stereo(b, srcEnc, channels, encoding, pcm);
                        int step = rate / 25 * 2 * Pcm.bytes(encoding);
                        while (pcm.hasRemaining()) {
                            synchronized (lock) {
                                while (!quit && !playing && seekUs < 0) {
                                    if (awake.isHeld()) awake.release();
                                    if (announced) {
                                        announced = false;
                                        out.pause();
                                        listener.on(this, "paused", "");
                                    }
                                    lock.wait();
                                }
                                if (quit || seekUs >= 0) break;
                            }
                            if (!awake.isHeld()) awake.acquire(6 * 3600_000L);
                            if (out.getPlayState() != AudioTrack.PLAYSTATE_PLAYING) out.play();
                            int from = pcm.position();
                            int n = out.write(pcm, Math.min(step, pcm.remaining()), AudioTrack.WRITE_BLOCKING);
                            Tap ear = tap;
                            if (ear != null && n > 0) {
                                ByteBuffer copy = pcm.duplicate();
                                copy.position(from);
                                ear.sent(copy, n);
                            }
                            if (n < 0) throw new Exception("salida " + n);
                            written += n / (2L * Pcm.bytes(encoding));
                            if (!announced && n > 0) {
                                announced = true;
                                listener.on(this, "playing", "");
                            }
                            long now = System.nanoTime();
                            if (now - ticked > 1_000_000_000L) {
                                ticked = now;
                                listener.on(this, "tick", "");
                            }
                        }
                    }
                }
                if (!raw) codec.releaseOutputBuffer(o, false);

                if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) {
                    boolean over = drain(out, written);
                    if (over) {
                        lastPosUs = duration > 0 ? (long) (duration * 1e6) : lastPosUs;
                        synchronized (lock) {
                            playing = false;
                            // Parada al final: si vuelven a darle play, empieza de nuevo.
                            seekUs = 0;
                        }
                        if (awake.isHeld()) awake.release();
                        listener.on(this, "ended", "");
                        announced = false;
                        synchronized (lock) {
                            while (!quit && !playing && seekUs == 0) lock.wait();
                        }
                    }
                }
            }
        } catch (InterruptedException ignored) {
            // Cerrando.
        } catch (Throwable e) {
            boolean closing;
            synchronized (lock) {
                closing = quit;
            }
            if (!closing) listener.on(this, "error", e.getClass().getSimpleName() + ": " + e.getMessage());
        } finally {
            track = null;
            if (awake != null && awake.isHeld()) awake.release();
            if (out != null) out.release();
            if (codec != null) codec.release();
            ex.release();
        }
    }

    /** Espera a que se oiga lo último escrito. false si mientras tanto saltaron o cerraron. */
    private boolean drain(AudioTrack out, long written) throws InterruptedException {
        if (out == null) return true;
        // Con lo que falta puede no llenarse el búfer: stop() obliga a que suene igual.
        boolean stopped = false;
        long seen = -1;
        int still = 0;
        while (true) {
            synchronized (lock) {
                while (!quit && !playing && seekUs < 0) {
                    listener.on(this, "paused", "");
                    lock.wait();
                    if (playing) {
                        out.play();
                        listener.on(this, "playing", "");
                    }
                }
                if (quit || seekUs >= 0) return false;
                if (!stopped) {
                    out.stop();
                    stopped = true;
                }
                lock.wait(40);
            }
            long head = out.getPlaybackHeadPosition() & 0xFFFFFFFFL;
            if (head >= written || (head == 0 && seen > 0)) return true;
            still = head == seen ? still + 1 : 0;
            seen = head;
            if (still > 25) return true;
        }
    }
}
