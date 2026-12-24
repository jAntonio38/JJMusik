package app.jjmusik.reproductor;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Actualiza JJMusik desde la propia app: baja el APK publicado, comprueba que sea JJMusik, más
 * nuevo y con la misma firma, y abre el instalador de Android (que siempre pide confirmar).
 * La dirección está fija aquí: la página no puede pedir que se instale otra cosa.
 */
@CapacitorPlugin(name = "Update")
public class UpdatePlugin extends Plugin {

    static final String APK_URL = "https://github.com/jAntonio38/JJMusik/releases/latest/download/JJMusik.apk";
    /** Muy por encima de lo que pesa la app: si llega más, algo anda mal. */
    static final long MAX_BYTES = 200L * 1024 * 1024;
    private static final int TRIES = 4;

    /** Un solo hilo para todo: si la pantalla se rehace, lo nuevo espera a que termine lo viejo. */
    private static final ExecutorService worker = Executors.newSingleThreadExecutor();
    private static volatile boolean busy = false;
    private static volatile boolean cancelled = false;

    static File dir(Context c) {
        return new File(c.getCacheDir(), "actualizacion");
    }

    static File apk(Context c) {
        return new File(dir(c), "JJMusik.apk");
    }

    private static File part(Context c) {
        return new File(dir(c), "JJMusik.apk.parte");
    }

    @Override
    public void load() {
        super.load();
        // Ya se instaló (o se bajó a medias otro día): se libera el espacio.
        Context c = getContext();
        worker.execute(() -> clean(c));
    }

    static void clean(Context c) {
        File f = apk(c);
        if (f.exists() && problem(c, f) != null) f.delete();
        File p = part(c);
        if (p.exists()) p.delete();
    }

    /** Qué tiene de malo el archivo, o null si se puede instalar encima de esta app. */
    static String problem(Context c, File file) {
        PackageManager pm = c.getPackageManager();
        PackageInfo mine;
        try {
            mine = pm.getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNATURES);
        } catch (PackageManager.NameNotFoundException e) {
            return "No se pudo comprobar";
        }
        return problem(mine, pm.getPackageArchiveInfo(file.getPath(), PackageManager.GET_SIGNATURES));
    }

    static String problem(PackageInfo mine, PackageInfo theirs) {
        if (theirs == null) return "La descarga está dañada";
        if (!mine.packageName.equals(theirs.packageName)) return "El archivo no es JJMusik";
        if (PackageInfoCompat.getLongVersionCode(theirs) <= PackageInfoCompat.getLongVersionCode(mine)) return "Ya tienes esa versión";
        // Sin firma legible no se rechaza aquí: Android la compara igualmente al instalar.
        if (theirs.signatures != null && theirs.signatures.length > 0 && !set(mine.signatures).equals(set(theirs.signatures))) return "La firma no es la de JJMusik";
        return null;
    }

    private static Set<Signature> set(Signature[] s) {
        return s == null ? new HashSet<>() : new HashSet<>(Arrays.asList(s));
    }

    private long readyVersion() {
        File f = apk(getContext());
        if (busy || !f.exists() || problem(getContext(), f) != null) return 0;
        PackageInfo i = getContext().getPackageManager().getPackageArchiveInfo(f.getPath(), 0);
        return i == null ? 0 : PackageInfoCompat.getLongVersionCode(i);
    }

    @PluginMethod
    public void state(PluginCall call) {
        worker.execute(() -> {
            JSObject r = new JSObject();
            r.put("ready", readyVersion());
            r.put("allowed", getContext().getPackageManager().canRequestPackageInstalls());
            call.resolve(r);
        });
    }

    @PluginMethod
    public void download(PluginCall call) {
        if (busy) {
            call.reject("Ya se está descargando");
            return;
        }
        busy = true;
        cancelled = false;
        worker.execute(() -> {
            Context c = getContext();
            try {
                File dir = dir(c);
                if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("Sin espacio para la descarga");
                File part = part(c);
                part.delete();
                fetch(APK_URL, part);
                String bad = problem(c, part);
                if (bad != null) {
                    part.delete();
                    throw new IOException(bad);
                }
                File done = apk(c);
                done.delete();
                if (!part.renameTo(done)) throw new IOException("No se pudo guardar la descarga");
                busy = false;
                JSObject r = new JSObject();
                r.put("ready", readyVersion());
                call.resolve(r);
            } catch (Exception e) {
                busy = false;
                if (cancelled) part(c).delete();
                call.reject(cancelled ? "cancelada" : e.getMessage() == null ? "No se pudo descargar" : e.getMessage());
            }
        });
    }

    /** Baja el archivo; si la conexión se corta, sigue donde iba. */
    void fetch(String url, File to) throws IOException {
        IOException last = null;
        for (int i = 0; i < TRIES && !cancelled; i++) {
            long have = to.length();
            HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
            try {
                h.setConnectTimeout(15_000);
                h.setReadTimeout(20_000);
                h.setRequestProperty("Accept-Encoding", "identity");
                if (have > 0) h.setRequestProperty("Range", "bytes=" + have + "-");
                int code = h.getResponseCode();
                if (code != 200 && code != 206) throw new IOException("El servidor respondió " + code);
                boolean follow = code == 206 && have > 0;
                long base = follow ? have : 0;
                long total = h.getContentLengthLong() < 0 ? -1 : base + h.getContentLengthLong();
                if (total > MAX_BYTES) throw new IOException("El archivo es demasiado grande");
                long got = base;
                long told = 0;
                try (InputStream in = h.getInputStream(); FileOutputStream out = new FileOutputStream(to, follow)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        if (cancelled) throw new IOException("cancelada");
                        out.write(buf, 0, n);
                        got += n;
                        if (got > MAX_BYTES) throw new IOException("El archivo es demasiado grande");
                        long now = System.currentTimeMillis();
                        if (now - told > 150) {
                            told = now;
                            progress(got, total);
                        }
                    }
                }
                if (total > 0 && got < total) throw new IOException("Se cortó la conexión");
                progress(got, total);
                return;
            } catch (IOException e) {
                last = e;
                if (cancelled || i == TRIES - 1) break;
                pause(1500L * (i + 1));
            } finally {
                h.disconnect();
            }
        }
        throw last == null ? new IOException("cancelada") : last;
    }

    void pause(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    void progress(long got, long total) {
        JSObject r = new JSObject();
        r.put("got", got);
        r.put("total", total);
        notifyListeners("progress", r);
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        cancelled = true;
        call.resolve();
    }

    /** Abre el instalador. La primera vez Android pide permitir que JJMusik instale apps. */
    @PluginMethod
    public void install(PluginCall call) {
        if (getContext().getPackageManager().canRequestPackageInstalls()) {
            open(call);
            return;
        }
        if (!call.getBoolean("ask", true)) {
            reply(call, false);
            return;
        }
        Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
        try {
            startActivityForResult(call, i, "allowed");
        } catch (Exception e) {
            call.reject("No se pudo abrir el permiso");
        }
    }

    @ActivityCallback
    private void allowed(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (getContext().getPackageManager().canRequestPackageInstalls()) open(call);
        else reply(call, false);
    }

    private void open(PluginCall call) {
        worker.execute(() -> {
            Context c = getContext();
            File f = apk(c);
            // Se vuelve a mirar justo antes: solo se abre lo que esta app comprobó.
            String bad = f.exists() ? problem(c, f) : "Falta la descarga";
            if (bad != null) {
                f.delete();
                call.reject(bad);
                return;
            }
            Activity a = getActivity();
            a.runOnUiThread(() -> {
                try {
                    a.startActivity(intent(c, f));
                    reply(call, true);
                } catch (Exception e) {
                    call.reject("No se pudo abrir el instalador");
                }
            });
        });
    }

    static Intent intent(Context c, File f) {
        Uri uri = FileProvider.getUriForFile(c, c.getPackageName() + ".fileprovider", f);
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(uri, "application/vnd.android.package-archive");
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        return i;
    }

    private static void reply(PluginCall call, boolean opened) {
        JSObject r = new JSObject();
        r.put("opened", opened);
        call.resolve(r);
    }

    @Override
    protected void handleOnDestroy() {
        cancelled = true;
        super.handleOnDestroy();
    }
}
