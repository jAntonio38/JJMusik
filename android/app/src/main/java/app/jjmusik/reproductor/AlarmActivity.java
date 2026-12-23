package app.jjmusik.reproductor;

import android.app.Activity;
import android.content.Intent;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import android.widget.TextView;

/** Lo que se ve al sonar la alarma, también sobre la pantalla de bloqueo. */
public class AlarmActivity extends Activity {

    private final Runnable refresh = () -> runOnUiThread(this::show);

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        // Las teclas de volumen mueven el de la alarma.
        setVolumeControlStream(AudioManager.STREAM_ALARM);
        setContentView(R.layout.alarm_screen);
        findViewById(R.id.alarm_stop).setOnClickListener((v) -> send(AlarmService.STOP));
        findViewById(R.id.alarm_snooze).setOnClickListener((v) -> send(AlarmService.SNOOZE));
    }

    private void send(String action) {
        startService(new Intent(this, AlarmService.class).setAction(action));
        finish();
    }

    @Override
    protected void onStart() {
        super.onStart();
        AlarmService.onChange = refresh;
        show();
    }

    @Override
    protected void onStop() {
        if (AlarmService.onChange == refresh) AlarmService.onChange = null;
        super.onStop();
    }

    private void show() {
        AlarmStore.Alarm a = AlarmService.ringing;
        if (a == null) {
            finish();
            return;
        }
        ((TextView) findViewById(R.id.alarm_status)).setText(AlarmService.describe(a));
    }
}
