package app.jjmusik.reproductor;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.view.View;
import android.widget.TextView;
import androidx.test.core.app.ApplicationProvider;
import java.io.File;
import java.io.FileOutputStream;
import java.time.Duration;
import java.util.Calendar;
import java.util.TimeZone;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.android.controller.ServiceController;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;
import org.robolectric.shadow.api.Shadow;
import org.robolectric.shadows.ShadowAlarmManager;
import org.robolectric.shadows.ShadowLooper;
import org.robolectric.shadows.ShadowNotificationManager;
import org.robolectric.shadows.ShadowService;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, qualifiers = "es-w411dp-h890dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class AlarmTest {

    private Context app;
    private ShadowAlarmManager alarms;

    @Before
    public void setUp() {
        app = ApplicationProvider.getApplicationContext();
        alarms = Shadow.extract(app.getSystemService(Context.ALARM_SERVICE));
    }

    private static long at(TimeZone z, int y, int mo, int d, int h, int mi) {
        Calendar c = Calendar.getInstance(z);
        c.clear();
        c.set(y, mo - 1, d, h, mi, 0);
        return c.getTimeInMillis();
    }

    private static AlarmStore.Alarm alarm(int id, int h, int m, int days) {
        AlarmStore.Alarm a = new AlarmStore.Alarm();
        a.id = id;
        a.hour = h;
        a.minute = m;
        a.days = days;
        a.name = "Radio Prueba";
        return a;
    }

    /** La pantalla de la alarma, tal como se vería. */
    private void screenshot(String name) throws Exception {
        AlarmActivity a = Robolectric.buildActivity(AlarmActivity.class).setup().get();
        View v = a.getWindow().getDecorView();
        assertTrue(((TextView) a.findViewById(R.id.alarm_status)).getText().length() > 3);
        String out = System.getProperty("jj.capturas", "");
        if (out.isEmpty()) return;
        Bitmap b = Bitmap.createBitmap(v.getWidth(), v.getHeight(), Bitmap.Config.ARGB_8888);
        v.draw(new Canvas(b));
        try (FileOutputStream f = new FileOutputStream(new File(out, name + ".png"))) {
            b.compress(Bitmap.CompressFormat.PNG, 100, f);
        }
    }

    @Test
    public void nextTime() {
        TimeZone z = TimeZone.getTimeZone("America/Monterrey");
        // Miércoles 23 de diciembre de 2026, 22:00
        long now = at(z, 2026, 12, 23, 22, 0);
        assertEquals(at(z, 2026, 12, 24, 7, 0), AlarmStore.next(7, 0, 0, now, z));
        assertEquals(at(z, 2026, 12, 23, 22, 1), AlarmStore.next(22, 1, 0, now, z));
        // Justo a esa hora ya no cuenta: pasa al día siguiente.
        assertEquals(at(z, 2026, 12, 24, 22, 0), AlarmStore.next(22, 0, 0, now, z));
        assertEquals("solo lunes", at(z, 2026, 12, 28, 7, 0), AlarmStore.next(7, 0, 1, now, z));
        assertEquals("solo domingo", at(z, 2026, 12, 27, 7, 0), AlarmStore.next(7, 0, 64, now, z));
        assertEquals("mismo día, la otra semana", at(z, 2026, 12, 30, 7, 0), AlarmStore.next(7, 0, 4, now, z));
        assertEquals("lunes a viernes, un viernes de noche", at(z, 2026, 12, 28, 6, 30),
            AlarmStore.next(6, 30, 31, at(z, 2026, 12, 25, 23, 0), z));
        // Con cambio de horario la hora del reloj se respeta.
        TimeZone ny = TimeZone.getTimeZone("America/New_York");
        assertEquals(at(ny, 2027, 3, 14, 7, 0), AlarmStore.next(7, 0, 0, at(ny, 2027, 3, 13, 22, 0), ny));
    }

    @Test
    public void scheduleSnoozeAndOneShot() {
        AlarmStore.save(app, alarm(1, 7, 0, 0));
        AlarmStore.save(app, alarm(2, 8, 0, 31));
        assertEquals(2, alarms.getScheduledAlarms().size());
        assertNotNull("sale el icono de alarma del sistema", ((AlarmManager) app.getSystemService(Context.ALARM_SERVICE)).getNextAlarmClock());
        long now = System.currentTimeMillis();
        // La de una vez sonó: queda apagada, pero se puede posponer.
        AlarmStore.rang(app, 1, now);
        assertFalse(AlarmStore.find(app, 1).enabled);
        assertEquals(0, AlarmStore.when(AlarmStore.find(app, 1), now));
        AlarmStore.snooze(app, 1, now + 600_000);
        assertEquals(now + 600_000, AlarmStore.when(AlarmStore.find(app, 1), now));
        assertEquals(2, alarms.getScheduledAlarms().size());
        AlarmStore.rang(app, 1, now + 600_000);
        assertEquals(1, alarms.getScheduledAlarms().size());
        // La que se repite sigue encendida.
        AlarmStore.rang(app, 2, now);
        assertTrue(AlarmStore.find(app, 2).enabled);
        AlarmStore.remove(app, 2);
        assertEquals(0, alarms.getScheduledAlarms().size());
        assertNull(AlarmStore.find(app, 2));
    }

    @Test
    public void missedWhileOff() {
        AlarmStore.save(app, alarm(3, 7, 0, 0));
        long target = AlarmStore.find(app, 3).at;
        assertTrue(target > 0);
        // El teléfono se enciende dos horas después: no debe sonar al día siguiente por sorpresa.
        AlarmStore.schedule(app, target + 7_200_000);
        assertFalse(AlarmStore.find(app, 3).enabled);
        assertEquals(0, alarms.getScheduledAlarms().size());
    }

    @Test
    public void bootSchedulesAgain() {
        AlarmStore.save(app, alarm(4, 7, 0, 127));
        alarms.getScheduledAlarms().clear();
        new AlarmReceiver().onReceive(app, new Intent(Intent.ACTION_LOCKED_BOOT_COMPLETED));
        assertEquals(1, alarms.getScheduledAlarms().size());
    }

    @Test
    public void ringsFallsBackToToneAndStops() throws Exception {
        AlarmStore.Alarm a = alarm(5, 7, 0, 127);
        a.url = "https://example.invalid/radio.mp3";
        AlarmStore.save(app, a);
        ServiceController<AlarmService> c = Robolectric.buildService(
            AlarmService.class,
            new Intent(app, AlarmService.class).setAction(AlarmService.START).putExtra(AlarmStore.EXTRA_ID, 5)
        ).create().startCommand(0, 1);
        NotificationManager nm = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
        Notification n = ((ShadowNotificationManager) Shadow.extract(nm)).getAllNotifications().get(0);
        assertNotNull(n.fullScreenIntent);
        assertEquals(2, n.actions.length);
        assertTrue(n.extras.getString(Notification.EXTRA_TITLE), n.extras.getString(Notification.EXTRA_TITLE).startsWith("Alarma · 7:00"));
        // La emisora no contesta: a los 12 segundos ya es el tono.
        ShadowLooper.shadowMainLooper().idleFor(Duration.ofMillis(AlarmService.PATIENCE_MS + 500));
        assertEquals(AlarmService.TONE, AlarmService.state);
        assertTrue(AlarmService.describe(AlarmService.ringing).contains("tono"));
        screenshot("alarma-tono");
        c.withIntent(new Intent(app, AlarmService.class).setAction(AlarmService.SNOOZE)).startCommand(0, 2);
        assertTrue(((ShadowService) Shadow.extract(c.get())).isStoppedBySelf());
        assertTrue(AlarmStore.find(app, 5).snooze > System.currentTimeMillis());
        c.destroy();
        assertNull(AlarmService.ringing);
    }
}
