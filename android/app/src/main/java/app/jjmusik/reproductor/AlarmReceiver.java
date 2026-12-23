package app.jjmusik.reproductor;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.core.content.ContextCompat;

/** Llega la hora de una alarma, o algo que obliga a volver a programarlas (reinicio, cambio de hora…). */
public class AlarmReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (AlarmStore.ACTION_RING.equals(intent.getAction())) {
            int id = intent.getIntExtra(AlarmStore.EXTRA_ID, 0);
            ContextCompat.startForegroundService(
                context,
                new Intent(context, AlarmService.class).setAction(AlarmService.START).putExtra(AlarmStore.EXTRA_ID, id)
            );
            return;
        }
        AlarmStore.schedule(context, System.currentTimeMillis());
    }
}
