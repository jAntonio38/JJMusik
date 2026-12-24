package app.jjmusik.reproductor;

import android.app.ActivityManager;
import android.app.AlertDialog;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.PowerManager;
import android.provider.Settings;
import android.content.pm.PackageInfo;
import android.os.Build;
import android.webkit.WebView;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import androidx.core.app.NotificationManagerCompat;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/**
 * Diagnóstico para encontrar por qué se cierra la app:
 * - log(): la página va apuntando cada paso (tocar play, cargar la canción...) en un archivo.
 * - getReport(): al abrir la app, cuenta cómo terminó la vez anterior según Android
 *   (fallo nativo, falta de memoria...) y cuáles fueron los últimos pasos apuntados.
 * - alert(): muestra un mensaje; con report, lleva un botón para reportarlo (action: "report").
 */
@CapacitorPlugin(
    name = "Diag",
    permissions = { @Permission(strings = { "android.permission.POST_NOTIFICATIONS" }, alias = "notifications") }
)
public class DiagPlugin extends Plugin {

    static final String CRUMBS_FILE = "pasos.txt";
    static final String ERROR_FILE = "ultimo-error.txt";
    private static final int MAX_CRUMB_BYTES = 6000;

    private String previousCrumbs = "";
    private String previousError = "";
    private final SimpleDateFormat clock = new SimpleDateFormat("HH:mm:ss.SSS", Locale.US);

    @Override
    public void load() {
        super.load();
        File dir = getContext().getFilesDir();
        previousCrumbs = readAndDelete(new File(dir, CRUMBS_FILE));
        previousError = readAndDelete(new File(dir, ERROR_FILE));
    }

    private static String readAndDelete(File file) {
        if (!file.exists()) return "";
        try {
            String text = new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8);
            //noinspection ResultOfMethodCallIgnored
            file.delete();
            return text;
        } catch (Exception e) {
            return "";
        }
    }

    @PluginMethod
    public void log(PluginCall call) {
        String msg = call.getString("msg", "");
        File file = new File(getContext().getFilesDir(), CRUMBS_FILE);
        try {
            if (file.length() > MAX_CRUMB_BYTES) {
                // Se queda con la segunda mitad para que el archivo no crezca sin fin.
                String old = new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8);
                String keep = old.substring(old.length() / 2);
                try (FileOutputStream out = new FileOutputStream(file, false)) {
                    out.write(keep.getBytes(StandardCharsets.UTF_8));
                }
            }
            try (FileOutputStream out = new FileOutputStream(file, true)) {
                out.write((clock.format(new Date()) + "  " + msg + "\n").getBytes(StandardCharsets.UTF_8));
                out.getFD().sync();
            }
        } catch (Exception ignored) {
            // El diagnóstico nunca debe romper la app.
        }
        call.resolve();
    }

    @PluginMethod
    public void getReport(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("crumbs", previousCrumbs);
        ret.put("javaError", previousError);
        ret.put("device", deviceInfo(getContext()));

        StringBuilder exits = new StringBuilder();
        boolean abnormal = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            SharedPreferences prefs = getContext().getSharedPreferences("diag", Context.MODE_PRIVATE);
            long seen = prefs.getLong("lastExitSeen", 0);
            long newest = seen;
            ActivityManager am = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
            if (am != null) {
                List<ApplicationExitInfo> infos = am.getHistoricalProcessExitReasons(getContext().getPackageName(), 0, 5);
                for (ApplicationExitInfo info : infos) {
                    if (info.getTimestamp() <= seen) continue;
                    newest = Math.max(newest, info.getTimestamp());
                    if (!isAbnormal(info.getReason())) continue;
                    abnormal = true;
                    exits
                        .append("• ")
                        .append(new SimpleDateFormat("dd/MM HH:mm:ss", Locale.US).format(new Date(info.getTimestamp())))
                        .append("  ")
                        .append(reasonName(info.getReason()))
                        .append(" (estado ")
                        .append(info.getStatus())
                        .append(", ")
                        .append(info.getProcessName())
                        .append(", memoria ")
                        .append(info.getPss() / 1024)
                        .append(" MB)");
                    if (info.getDescription() != null) exits.append("\n  ").append(info.getDescription());
                    exits.append("\n");
                }
                prefs.edit().putLong("lastExitSeen", newest).apply();
            }
        }
        ret.put("exits", exits.toString());
        ret.put("crashed", abnormal || !previousError.isEmpty());
        call.resolve(ret);
    }

    @PluginMethod
    public void alert(PluginCall call) {
        final String title = call.getString("title", "JJMusik");
        final String message = call.getString("message", "");
        final boolean wantsBackground = call.getBoolean("offerBattery", false);
        final boolean offerBattery = wantsBackground && !isUnrestricted();
        // Ya sin restricciones y aun así la cerró: en OnePlus falta «Permitir actividad en segundo plano».
        final boolean offerSettings = wantsBackground && !offerBattery;
        final boolean report = call.getBoolean("report", false);
        final JSObject answer = new JSObject();
        getActivity()
            .runOnUiThread(() -> {
                AlertDialog.Builder b = new AlertDialog.Builder(getActivity())
                    .setTitle(title)
                    .setMessage(message)
                    // Se responde una sola vez, se cierre como se cierre.
                    .setOnDismissListener((d) -> call.resolve(answer));
                if (report) {
                    b.setPositiveButton("Reportar", (d, w) -> answer.put("action", "report"));
                    b.setNegativeButton("Cerrar", null);
                } else b.setPositiveButton("Entendido", null);
                if (offerBattery) b.setNeutralButton("Permitir segundo plano", (d, w) -> openBatteryExemption());
                else if (offerSettings) b.setNeutralButton("Ajustes de JJMusik", (d, w) -> openAppSettings());
                b.show();
            });
    }

    // ---------- permiso para sonar en segundo plano (sin optimización de batería)

    private boolean isUnrestricted() {
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        return pm != null && pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
    }

    /** Abre el diálogo de Android «¿Permitir que la app se ejecute siempre en segundo plano?». */
    private void openBatteryExemption() {
        String pkg = getContext().getPackageName();
        try {
            Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + pkg));
            getActivity().startActivity(i);
        } catch (Exception e) {
            try {
                Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg));
                getActivity().startActivity(i);
            } catch (Exception ignored) {
                // Sin pantalla de ajustes disponible.
            }
        }
    }

    private void openAppSettings() {
        try {
            Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
            getActivity().startActivity(i);
        } catch (Exception ignored) {
            // Sin pantalla de ajustes disponible.
        }
    }

    private boolean notificationsOn() {
        return NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
    }

    @PluginMethod
    public void battery(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("unrestricted", isUnrestricted());
        ret.put("notifications", notificationsOn());
        ret.put("maker", Build.MANUFACTURER);
        call.resolve(ret);
    }

    /** Pide el permiso de notificaciones (Android 13+): sin él no se ven los controles de la música. */
    @PluginMethod
    public void notifications(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("granted", notificationsOn());
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationsResult");
    }

    @PermissionCallback
    private void notificationsResult(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", getPermissionState("notifications") == PermissionState.GRANTED && notificationsOn());
        call.resolve(ret);
    }

    @PluginMethod
    public void appSettings(PluginCall call) {
        getActivity().runOnUiThread(this::openAppSettings);
        call.resolve();
    }

    /** Abre un enlace https en el navegador del teléfono (para descargar la versión nueva). */
    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url", "");
        if (url == null || !url.startsWith("https://")) {
            call.reject("Enlace no válido");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("No se pudo abrir el navegador", e);
        }
    }

    @PluginMethod
    public void allowBackground(PluginCall call) {
        getActivity().runOnUiThread(this::openBatteryExemption);
        call.resolve();
    }

    private static boolean isAbnormal(int reason) {
        switch (reason) {
            case ApplicationExitInfo.REASON_EXIT_SELF:
            case ApplicationExitInfo.REASON_USER_REQUESTED:
            case ApplicationExitInfo.REASON_USER_STOPPED:
            case ApplicationExitInfo.REASON_PACKAGE_UPDATED:
            case ApplicationExitInfo.REASON_PACKAGE_STATE_CHANGE:
            case ApplicationExitInfo.REASON_PERMISSION_CHANGE:
                return false;
            default:
                return true;
        }
    }

    private static String reasonName(int reason) {
        switch (reason) {
            case ApplicationExitInfo.REASON_CRASH:
                return "FALLO JAVA";
            case ApplicationExitInfo.REASON_CRASH_NATIVE:
                return "FALLO NATIVO";
            case ApplicationExitInfo.REASON_ANR:
                return "APP CONGELADA (ANR)";
            case ApplicationExitInfo.REASON_LOW_MEMORY:
                return "SIN MEMORIA";
            case ApplicationExitInfo.REASON_SIGNALED:
                return "CERRADA POR EL SISTEMA (señal)";
            case ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE:
                return "USO EXCESIVO DE RECURSOS";
            case ApplicationExitInfo.REASON_INITIALIZATION_FAILURE:
                return "FALLO AL INICIAR";
            case ApplicationExitInfo.REASON_DEPENDENCY_DIED:
                return "MURIÓ UN COMPONENTE";
            case ApplicationExitInfo.REASON_OTHER:
                return "OTRO MOTIVO";
            default:
                return "MOTIVO " + reason;
        }
    }

    static String deviceInfo(Context context) {
        String webview = "?";
        PackageInfo pkg = WebView.getCurrentWebViewPackage();
        if (pkg != null) webview = pkg.packageName + " " + pkg.versionName;
        return Build.MANUFACTURER + " " + Build.MODEL + " · Android " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ") · WebView " + webview;
    }
}
