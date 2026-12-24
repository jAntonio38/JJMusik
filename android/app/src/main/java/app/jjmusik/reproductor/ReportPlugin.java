package app.jjmusik.reproductor;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;

/**
 * Reportar un fallo: abre WhatsApp, Telegram, el correo… con el mensaje ya escrito.
 * JJMusik no envía nada por su cuenta: el usuario elige a quién y toca enviar.
 */
@CapacitorPlugin(name = "Report")
public class ReportPlugin extends Plugin {

    static File image(Context c) {
        return new File(new File(c.getCacheDir(), "reporte"), "captura.jpg");
    }

    @Override
    public void load() {
        super.load();
        // La captura del reporte anterior ya no hace falta.
        image(getContext()).delete();
    }

    @PluginMethod
    public void send(PluginCall call) {
        String text = call.getString("text", "");
        String subject = call.getString("subject", "JJMusik");
        String email = call.getString("email");
        String base64 = call.getString("image");
        Context c = getContext();
        Uri photo = null;
        if (base64 != null && !base64.isEmpty()) {
            try {
                photo = save(c, base64);
            } catch (IOException | IllegalArgumentException e) {
                call.reject("No se pudo preparar la captura");
                return;
            }
        }
        Intent intent = intent(c, text, subject, email, photo);
        Activity a = getActivity();
        a.runOnUiThread(() -> {
            try {
                a.startActivity(intent);
                call.resolve();
            } catch (ActivityNotFoundException e) {
                call.reject(email == null ? "No hay ninguna app para compartir" : "No hay ninguna app de correo");
            }
        });
    }

    static Uri save(Context c, String base64) throws IOException {
        File f = image(c);
        File dir = f.getParentFile();
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("sin espacio");
        try (FileOutputStream out = new FileOutputStream(f)) {
            out.write(Base64.decode(base64, Base64.DEFAULT));
        }
        return FileProvider.getUriForFile(c, c.getPackageName() + ".fileprovider", f);
    }

    static Intent intent(Context c, String text, String subject, String email, Uri photo) {
        boolean mail = email != null && !email.isEmpty();
        Uri mailto = Uri.parse("mailto:" + (mail ? email : ""));
        Intent i;
        if (mail && photo == null) i = new Intent(Intent.ACTION_SENDTO, mailto);
        else {
            i = new Intent(Intent.ACTION_SEND);
            i.setType(photo == null ? "text/plain" : "image/jpeg");
            // Solo apps de correo, aunque lleve una foto.
            if (mail) i.setSelector(new Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:")));
        }
        if (mail) i.putExtra(Intent.EXTRA_EMAIL, new String[] { email });
        i.putExtra(Intent.EXTRA_SUBJECT, subject);
        i.putExtra(Intent.EXTRA_TEXT, text);
        if (photo != null) {
            i.putExtra(Intent.EXTRA_STREAM, photo);
            // Con ClipData, el permiso de lectura le llega a la app que se elija.
            i.setClipData(ClipData.newUri(c.getContentResolver(), "captura", photo));
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        }
        return mail ? i : Intent.createChooser(i, "Enviar el reporte por…");
    }
}
