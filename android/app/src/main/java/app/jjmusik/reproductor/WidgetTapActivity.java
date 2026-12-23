package app.jjmusik.reproductor;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

/** Pantalla invisible para los botones del widget en pausa: pasa el aviso o abre la app. */
public class WidgetTapActivity extends Activity {

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        String action = getIntent().getStringExtra(PlayerWidget.EXTRA);
        if (!WidgetPlugin.send(action)) {
            startActivity(
                new Intent(this, MainActivity.class)
                    .setAction(Intent.ACTION_MAIN)
                    .addCategory(Intent.CATEGORY_LAUNCHER)
                    .putExtra(PlayerWidget.EXTRA, action)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            );
        }
        finish();
    }
}
