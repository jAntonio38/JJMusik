package app.jjmusik.reproductor;

import android.content.Context;
import android.os.Bundle;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import java.io.File;
import java.io.FileOutputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;

public class MainActivity extends BridgeActivity {

    private static boolean crashLoggerInstalled = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        installCrashLogger();
        registerPlugin(DiagPlugin.class);
        registerPlugin(AudioOutPlugin.class);
        registerPlugin(FolderPlugin.class);
        registerPlugin(DecoderPlugin.class);
        registerPlugin(WidgetPlugin.class);
        registerPlugin(AlarmPlugin.class);
        registerPlugin(UpdatePlugin.class);
        registerPlugin(ReportPlugin.class);
        registerPlugin(PurePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        // Sirve las canciones de las carpetas del teléfono sin copiarlas.
        bridge.setWebViewClient(new SongWebViewClient(bridge));

        // Si Android cierra el motor de la página (falta de memoria o un fallo),
        // por defecto se cierra toda la app. Así, en cambio, se vuelve a abrir la vista
        // y la página enseña qué pasó (lo lee DiagPlugin).
        bridge.addWebViewListener(
            new WebViewListener() {
                @Override
                public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    String why = detail.didCrash()
                        ? "el motor de la página falló"
                        : "Android cerró el motor de la página para liberar memoria";
                    writeReport(getApplicationContext(), "La vista se reinició: " + why + ".");
                    runOnUiThread(MainActivity.this::recreate);
                    return true;
                }
            }
        );
    }

    private void installCrashLogger() {
        if (crashLoggerInstalled) return;
        crashLoggerInstalled = true;
        final Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        final Context app = getApplicationContext();
        Thread.setDefaultUncaughtExceptionHandler((thread, error) -> {
            try {
                StringWriter trace = new StringWriter();
                error.printStackTrace(new PrintWriter(trace));
                String text = trace.toString();
                writeReport(app, "Error Java en " + thread.getName() + ":\n" + (text.length() > 1800 ? text.substring(0, 1800) : text));
            } catch (Throwable ignored) {
                // Lo importante es no tapar el error original.
            }
            if (previous != null) previous.uncaughtException(thread, error);
        });
    }

    private static void writeReport(Context context, String text) {
        try (FileOutputStream out = new FileOutputStream(new File(context.getFilesDir(), DiagPlugin.ERROR_FILE))) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
        } catch (Exception ignored) {
            // Sin informe, pero la app sigue.
        }
    }
}
