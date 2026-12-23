package app.jjmusik.reproductor;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import java.util.Calendar;

/**
 * Hace sonar la alarma: la emisora elegida, subiendo el volumen poco a poco. Si no hay internet
 * o la emisora no contesta en unos segundos, suena un tono guardado en la app. No depende de la
 * página: funciona con JJMusik cerrada.
 */
public class AlarmService extends Service {

    static final String START = "app.jjmusik.reproductor.ALARMA_SUENA";
    static final String STOP = "app.jjmusik.reproductor.ALARMA_DETENER";
    static final String SNOOZE = "app.jjmusik.reproductor.ALARMA_POSPONER";
    static final String TEST = "prueba";

    static final int CONNECTING = 1;
    static final int RADIO = 2;
    static final int TONE = 3;

    private static final String CHANNEL = "alarma";
    private static final int NOTIFICATION = 77;
    private static final int NOTIFICATION_MISSED = 78;
    /** Lo que se espera a la emisora antes de pasar al tono. */
    static final long PATIENCE_MS = 12_000;
    private static final long FADE_MS = 40_000;
    private static final long MAX_MS = 30 * 60_000L;

    /** Lo que ve la pantalla de la alarma. */
    static volatile AlarmStore.Alarm ringing;
    static volatile int state;
    static volatile Runnable onChange;

    private final Handler main = new Handler(Looper.getMainLooper());
    private MediaPlayer player;
    private PowerManager.WakeLock wake;
    private WifiManager.WifiLock wifi;
    private AudioFocusRequest focus;
    private Vibrator vibrator;
    private long fadeFrom;
    private boolean test;

    private final Runnable giveUp = () -> tone();
    private final Runnable calm = () -> {
        if (vibrator != null) vibrator.cancel();
        vibrator = null;
    };
    private final Runnable timeout = () -> {
        missed();
        finish();
    };
    private final Runnable fade = new Runnable() {
        @Override
        public void run() {
            if (player == null) return;
            float t = Math.min(1f, (System.currentTimeMillis() - fadeFrom) / (float) (state == TONE ? FADE_MS / 3 : FADE_MS));
            // Al cuadrado: el oído lo nota como una subida pareja.
            float v = 0.12f + 0.88f * t * t;
            try {
                player.setVolume(v, v);
            } catch (IllegalStateException ignored) {
                return;
            }
            if (t < 1f) main.postDelayed(this, 400);
        }
    };

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (START.equals(action)) {
            AlarmStore.Alarm alarm = AlarmStore.find(this, intent.getIntExtra(AlarmStore.EXTRA_ID, 0));
            String draft = intent.getStringExtra(TEST);
            boolean isTest = draft != null;
            if (isTest) {
                try {
                    alarm = AlarmStore.Alarm.from(new org.json.JSONObject(draft));
                } catch (org.json.JSONException ignored) {
                    alarm = null;
                }
            }
            if (alarm == null) alarm = new AlarmStore.Alarm();
            start(alarm, isTest);
        } else if (SNOOZE.equals(action) && ringing != null) {
            if (!test) AlarmStore.snooze(this, ringing.id, System.currentTimeMillis() + AlarmStore.SNOOZE_MINUTES * 60_000L);
            finish();
        } else {
            finish();
        }
        return START_NOT_STICKY;
    }

    private void start(AlarmStore.Alarm alarm, boolean isTest) {
        silence();
        main.removeCallbacksAndMessages(null);
        test = isTest;
        ringing = alarm;
        state = CONNECTING;
        // Primero el aviso: Android exige mostrarlo enseguida.
        ServiceCompat.startForeground(this, NOTIFICATION, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        if (!isTest) AlarmStore.rang(this, alarm.id, System.currentTimeMillis());
        hold();
        AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        // Foco permanente: si JJMusik u otra app estaba sonando, no debe volver sola al detener la alarma.
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN).setAudioAttributes(attrs()).build();
        am.requestAudioFocus(focus);
        if (alarm.vibrate) vibrate();
        main.postDelayed(timeout, MAX_MS);
        // En una llamada solo vibra: un tono fuerte en el oído haría daño.
        int mode = am.getMode();
        if (mode == AudioManager.MODE_IN_CALL || mode == AudioManager.MODE_IN_COMMUNICATION) {
            vibrate();
            changed(TONE);
            return;
        }
        if (alarm.url.startsWith("https://")) radio(alarm.url);
        else tone();
        changed(state);
    }

    private static AudioAttributes attrs() {
        return new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build();
    }

    private void radio(String url) {
        main.postDelayed(giveUp, PATIENCE_MS);
        final MediaPlayer p = new MediaPlayer();
        player = p;
        p.setAudioAttributes(attrs());
        p.setOnPreparedListener((mp) -> {
            if (player != p) return;
            main.removeCallbacks(giveUp);
            startFade(p);
            p.start();
            changed(RADIO);
            // Ya se oye la emisora: la vibración sobra a los pocos segundos.
            main.postDelayed(calm, 15_000);
        });
        p.setOnInfoListener((mp, what, extra) -> {
            if (player != p) return false;
            // Se cortó la señal: se le da otra oportunidad y, si no vuelve, el tono.
            if (what == MediaPlayer.MEDIA_INFO_BUFFERING_START) main.postDelayed(giveUp, PATIENCE_MS);
            if (what == MediaPlayer.MEDIA_INFO_BUFFERING_END) main.removeCallbacks(giveUp);
            return false;
        });
        p.setOnErrorListener((mp, what, extra) -> {
            if (player == p) tone();
            return true;
        });
        // Una emisora no termina: si lo hace, se cayó.
        p.setOnCompletionListener((mp) -> {
            if (player == p) tone();
        });
        try {
            p.setDataSource(this, Uri.parse(url));
            p.prepareAsync();
        } catch (Exception e) {
            tone();
        }
    }

    private void tone() {
        silence();
        main.removeCallbacks(calm);
        vibrate();
        try {
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            player = MediaPlayer.create(this, R.raw.alarma, attrs(), am.generateAudioSessionId());
            if (player != null) {
                player.setLooping(true);
                startFade(player);
                player.start();
            }
        } catch (RuntimeException ignored) {
            // Queda la vibración.
        }
        changed(TONE);
        if (player != null) {
            main.removeCallbacks(fade);
            main.post(fade);
        }
    }

    private void startFade(MediaPlayer p) {
        fadeFrom = System.currentTimeMillis();
        p.setVolume(0.12f, 0.12f);
        main.removeCallbacks(fade);
        main.postDelayed(fade, 400);
    }

    private void vibrate() {
        if (vibrator != null) return;
        vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
        if (vibrator == null) return;
        AudioAttributes a = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build();
        vibrator.vibrate(VibrationEffect.createWaveform(new long[] { 0, 500, 900 }, 0), a);
    }

    /** El teléfono y el wifi no se duermen mientras suena. */
    private void hold() {
        if (wake == null) {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "jjmusik:alarma");
            wake.setReferenceCounted(false);
        }
        wake.acquire(MAX_MS + 60_000);
        try {
            if (wifi == null) {
                WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                wifi = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "jjmusik:alarma");
                wifi.setReferenceCounted(false);
            }
            wifi.acquire();
        } catch (RuntimeException ignored) {
            // Sin wifi: seguirá con datos o con el tono.
        }
    }

    private void silence() {
        main.removeCallbacks(giveUp);
        main.removeCallbacks(fade);
        MediaPlayer p = player;
        player = null;
        if (p != null) {
            try {
                p.release();
            } catch (RuntimeException ignored) {
                // Ya estaba cerrado.
            }
        }
    }

    private void changed(int s) {
        state = s;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        nm.notify(NOTIFICATION, notification());
        Runnable r = onChange;
        if (r != null) r.run();
    }

    private void finish() {
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        silence();
        main.removeCallbacksAndMessages(null);
        if (vibrator != null) vibrator.cancel();
        vibrator = null;
        if (focus != null) ((AudioManager) getSystemService(Context.AUDIO_SERVICE)).abandonAudioFocusRequest(focus);
        focus = null;
        if (wake != null && wake.isHeld()) wake.release();
        if (wifi != null && wifi.isHeld()) wifi.release();
        ringing = null;
        state = 0;
        Runnable r = onChange;
        if (r != null) r.run();
        super.onDestroy();
    }

    /** Como la escribe el teléfono: "6:30 a.m." o "18:30". */
    static String clock(Context c, AlarmStore.Alarm a) {
        Calendar when = Calendar.getInstance();
        when.set(Calendar.HOUR_OF_DAY, a.hour);
        when.set(Calendar.MINUTE, a.minute);
        return android.text.format.DateFormat.getTimeFormat(c).format(when.getTime());
    }

    static String describe(AlarmStore.Alarm a) {
        if (state == TONE) return a.url.isEmpty() ? "Tono de JJMusik" : "Sin señal de " + a.name + ": suena el tono";
        if (state == RADIO) return "En vivo · " + a.name;
        return a.name.isEmpty() ? "Buenos días" : "Sintonizando " + a.name + "…";
    }

    static PendingIntent action(Context c, String action, int code) {
        return PendingIntent.getService(
            c,
            code,
            new Intent(c, AlarmService.class).setAction(action),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );
    }

    private Notification notification() {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Alarma", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("La alarma con tu emisora");
            ch.setSound(null, null); // El sonido lo pone la emisora.
            ch.enableVibration(false);
            ch.setBypassDnd(true);
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(ch);
        }
        AlarmStore.Alarm a = ringing != null ? ringing : new AlarmStore.Alarm();
        PendingIntent open = PendingIntent.getActivity(
            this,
            70,
            new Intent(this, AlarmActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_USER_ACTION),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_alarm)
            .setContentTitle("Alarma · " + clock(this, a))
            .setContentText(describe(a))
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(open)
            .setFullScreenIntent(open, true)
            .addAction(0, "Detener", action(this, STOP, 71))
            .addAction(0, "Posponer " + AlarmStore.SNOOZE_MINUTES + " min", action(this, SNOOZE, 72))
            .build();
    }

    private void missed() {
        if (ringing == null) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        nm.notify(
            NOTIFICATION_MISSED,
            new NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_alarm)
                .setContentTitle("Alarma · " + clock(this, ringing))
                .setContentText("Sonó 30 minutos y se apagó sola.")
                .setAutoCancel(true)
                .build()
        );
    }
}
