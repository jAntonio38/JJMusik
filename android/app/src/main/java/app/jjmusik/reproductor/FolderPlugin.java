package app.jjmusik.reproductor;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.provider.DocumentsContract;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Carpetas del teléfono que se quedan en la app: se eligen con el selector de
 * Android, la app guarda el permiso para siempre, recorre sus canciones (con
 * subcarpetas) y lee sus etiquetas y carátulas con el lector nativo de Android.
 */
@CapacitorPlugin(name = "Folders")
public class FolderPlugin extends Plugin {

    private static final String PREFS = "carpetas";
    private static final Pattern AUDIO = Pattern.compile(
        ".*\\.(flac|mp3|m4a|aac|alac|wav|wave|aif|aiff|aifc|ogg|oga|opus|wma|ape|wv|mka|ac3|eac3|ec3|dsf|dff)$",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern LRC = Pattern.compile(".*\\.lrc$", Pattern.CASE_INSENSITIVE);
    private static final Pattern ART = Pattern.compile("^(cover|folder|front|albumart|album)\\.(jpe?g|png|webp)$", Pattern.CASE_INSENSITIVE);

    // ---------- carpetas guardadas

    private JSONArray saved() {
        try {
            return new JSONArray(getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("lista", "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    private void save(JSONArray list) {
        SharedPreferences.Editor ed = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit();
        ed.putString("lista", list.toString()).apply();
    }

    private boolean hasPermission(String uri) {
        for (UriPermission p : getContext().getContentResolver().getPersistedUriPermissions()) {
            if (p.getUri().toString().equals(uri) && p.isReadPermission()) return true;
        }
        return false;
    }

    @PluginMethod
    public void list(PluginCall call) {
        JSONArray list = saved();
        JSArray out = new JSArray();
        for (int i = 0; i < list.length(); i++) {
            JSONObject f = list.optJSONObject(i);
            if (f == null) continue;
            JSObject o = new JSObject();
            o.put("uri", f.optString("uri"));
            o.put("name", f.optString("name"));
            o.put("ok", hasPermission(f.optString("uri")));
            out.put(o);
        }
        JSObject ret = new JSObject();
        ret.put("folders", out);
        call.resolve(ret);
    }

    @PluginMethod
    public void pick(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
        );
        startActivityForResult(call, intent, "picked");
    }

    @ActivityCallback
    private void picked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.resolve(new JSObject());
            return;
        }
        Uri tree = data.getData();
        try {
            getContext().getContentResolver().takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (SecurityException e) {
            call.reject("Android no dio permiso permanente para esa carpeta");
            return;
        }
        String name = displayName(DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree)));
        if (name == null || name.isEmpty()) name = "Carpeta";
        JSONArray list = saved();
        boolean exists = false;
        for (int i = 0; i < list.length(); i++) {
            JSONObject f = list.optJSONObject(i);
            if (f != null && tree.toString().equals(f.optString("uri"))) exists = true;
        }
        if (!exists) {
            try {
                list.put(new JSONObject().put("uri", tree.toString()).put("name", name));
            } catch (Exception ignored) {
                // No pasa nada.
            }
            save(list);
        }
        JSObject ret = new JSObject();
        ret.put("uri", tree.toString());
        ret.put("name", name);
        call.resolve(ret);
    }

    // ---------- guardar un archivo de texto (copia de seguridad) donde el usuario elija

    @PluginMethod
    public void saveText(PluginCall call) {
        String text = call.getString("text");
        if (text == null) {
            call.reject("Falta el contenido");
            return;
        }
        // Mientras se elige la carpeta, Android guarda los datos de esta llamada y solo admite 1 MB:
        // con una copia grande cerraba la app. El contenido espera en un archivo privado.
        try (OutputStream out = new java.io.FileOutputStream(waiting())) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
        } catch (java.io.IOException e) {
            waiting().delete();
            call.reject("No hay espacio para preparar el archivo");
            return;
        }
        call.getData().remove("text");
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(call.getString("mime", "application/json"));
        intent.putExtra(Intent.EXTRA_TITLE, call.getString("name", "JJMusik.json"));
        try {
            startActivityForResult(call, intent, "textSaved");
        } catch (android.content.ActivityNotFoundException e) {
            waiting().delete();
            call.reject("Este teléfono no tiene un selector de archivos");
        }
    }

    private java.io.File waiting() {
        return new java.io.File(getContext().getCacheDir(), "texto-por-guardar");
    }

    @ActivityCallback
    void textSaved(PluginCall call, ActivityResult result) {
        if (call == null) return;
        try {
            finishSave(call, result);
        } finally {
            waiting().delete();
        }
    }

    private void finishSave(PluginCall call, ActivityResult result) {
        JSObject ret = new JSObject();
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            ret.put("saved", false);
            call.resolve(ret);
            return;
        }
        Uri uri = data.getData();
        java.io.File from = waiting();
        // Nunca se da por buena una copia vacía.
        if (from.length() == 0) {
            call.reject("El contenido se perdió. Inténtalo otra vez");
            return;
        }
        // "wt": si se eligió un archivo que ya existía, se vacía antes (si no, quedarían restos).
        try (OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
            if (out == null) throw new java.io.IOException("sin acceso");
            java.nio.file.Files.copy(from.toPath(), out);
            out.flush();
        } catch (Exception e) {
            call.reject("No se pudo guardar el archivo");
            return;
        }
        String name = displayName(uri);
        ret.put("saved", true);
        ret.put("name", name == null ? "" : name);
        call.resolve(ret);
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String uri = call.getString("uri", "");
        JSONArray list = saved();
        JSONArray keep = new JSONArray();
        for (int i = 0; i < list.length(); i++) {
            JSONObject f = list.optJSONObject(i);
            if (f != null && !uri.equals(f.optString("uri"))) keep.put(f);
        }
        save(keep);
        try {
            getContext().getContentResolver().releasePersistableUriPermission(Uri.parse(uri), Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (Exception ignored) {
            // Ya no estaba.
        }
        call.resolve();
    }

    // ---------- recorrer una carpeta

    @PluginMethod
    public void scan(PluginCall call) {
        String treeStr = call.getString("uri", "");
        Uri tree = Uri.parse(treeStr);
        if (!hasPermission(treeStr)) {
            call.reject("Sin permiso para la carpeta", "NO_PERMISSION");
            return;
        }
        ContentResolver cr = getContext().getContentResolver();
        String rootId = DocumentsContract.getTreeDocumentId(tree);
        String rootName = displayName(DocumentsContract.buildDocumentUriUsingTree(tree, rootId));
        if (rootName == null) rootName = "Carpeta";

        JSArray files = new JSArray();
        ArrayDeque<String[]> queue = new ArrayDeque<>();
        queue.add(new String[] { rootId, rootName });
        String[] cols = {
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_SIZE,
            DocumentsContract.Document.COLUMN_LAST_MODIFIED,
        };
        int dirs = 0;
        while (!queue.isEmpty() && dirs < 5000) {
            String[] dir = queue.poll();
            dirs++;
            Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, dir[0]);
            String art = null;
            JSArray here = new JSArray();
            try (Cursor c = cr.query(children, cols, null, null, null)) {
                if (c == null) continue;
                while (c.moveToNext()) {
                    String id = c.getString(0);
                    String name = c.getString(1);
                    String mime = c.getString(2);
                    if (name == null || name.startsWith(".")) continue;
                    if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                        queue.add(new String[] { id, dir[1] + "/" + name });
                        continue;
                    }
                    Uri doc = DocumentsContract.buildDocumentUriUsingTree(tree, id);
                    if (ART.matcher(name).matches()) {
                        art = doc.toString();
                        continue;
                    }
                    boolean lrc = LRC.matcher(name).matches();
                    if (!lrc && !AUDIO.matcher(name).matches() && (mime == null || !mime.startsWith("audio/"))) continue;
                    JSObject o = new JSObject();
                    o.put("uri", doc.toString());
                    o.put("name", name);
                    o.put("mime", mime != null ? mime : "");
                    o.put("size", c.isNull(3) ? 0 : c.getLong(3));
                    o.put("modified", c.isNull(4) ? 0 : c.getLong(4));
                    o.put("folder", dir[1]);
                    o.put("lrc", lrc);
                    here.put(o);
                }
            } catch (Exception ignored) {
                // Subcarpeta que no se puede leer: se salta.
            }
            for (int i = 0; i < here.length(); i++) {
                JSONObject o = here.optJSONObject(i);
                if (o == null) continue;
                try {
                    if (art != null) o.put("art", art);
                } catch (Exception ignored) {
                    // No pasa nada.
                }
                files.put(o);
            }
        }
        JSObject ret = new JSObject();
        ret.put("name", rootName);
        ret.put("files", files);
        call.resolve(ret);
    }

    // ---------- etiquetas de una canción

    @PluginMethod
    public void meta(PluginCall call) {
        Uri uri = Uri.parse(call.getString("uri", ""));
        String art = call.getString("art");
        JSObject o = new JSObject();
        MediaMetadataRetriever r = new MediaMetadataRetriever();
        try {
            r.setDataSource(getContext(), uri);
            putStr(o, "title", r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE));
            putStr(o, "artist", r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST));
            putStr(o, "album", r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM));
            putStr(o, "albumArtist", r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUMARTIST));
            putStr(o, "genre", r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_GENRE));
            putStr(o, "composer", r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_COMPOSER));
            putStr(o, "year", r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_YEAR));
            putStr(o, "track", r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_CD_TRACK_NUMBER));
            putStr(o, "mime", r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_MIMETYPE));
            putStr(o, "duration", r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION));
            putStr(o, "bitrate", r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_BITRATE));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                putStr(o, "sampleRate", r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_SAMPLERATE));
                putStr(o, "bitDepth", r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_BITS_PER_SAMPLE));
            }
            byte[] pic = r.getEmbeddedPicture();
            if (pic != null) putCover(o, pic);
        } catch (Exception ignored) {
            // Etiquetas ilegibles: se usa el nombre del archivo.
        } finally {
            try {
                r.release();
            } catch (Exception ignored) {
                // Nada.
            }
        }
        // Canales y frecuencia con el extractor (más fiable que las etiquetas).
        MediaExtractor ex = new MediaExtractor();
        try {
            ex.setDataSource(getContext(), uri, null);
            for (int i = 0; i < ex.getTrackCount(); i++) {
                MediaFormat f = ex.getTrackFormat(i);
                String mime = f.getString(MediaFormat.KEY_MIME);
                if (mime == null || !mime.startsWith("audio/")) continue;
                if (f.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) o.put("channels", f.getInteger(MediaFormat.KEY_CHANNEL_COUNT));
                if (f.containsKey(MediaFormat.KEY_SAMPLE_RATE) && !o.has("sampleRate")) o.put("sampleRate", f.getInteger(MediaFormat.KEY_SAMPLE_RATE));
                o.put("codecMime", mime);
                break;
            }
        } catch (Exception ignored) {
            // Nada.
        } finally {
            ex.release();
        }
        if (!o.has("cover") && art != null) {
            try (InputStream in = getContext().getContentResolver().openInputStream(Uri.parse(art))) {
                if (in != null) putCover(o, readAll(in, 8 * 1024 * 1024));
            } catch (Exception ignored) {
                // Sin carátula.
            }
        }
        call.resolve(o);
    }

    @PluginMethod
    public void readText(PluginCall call) {
        Uri uri = Uri.parse(call.getString("uri", ""));
        JSObject ret = new JSObject();
        try (InputStream in = getContext().getContentResolver().openInputStream(uri)) {
            ret.put("text", in != null ? new String(readAll(in, 512 * 1024), StandardCharsets.UTF_8) : "");
        } catch (Exception e) {
            ret.put("text", "");
        }
        call.resolve(ret);
    }

    // ---------- utilidades

    private String displayName(Uri doc) {
        try (Cursor c = getContext().getContentResolver().query(doc, new String[] { DocumentsContract.Document.COLUMN_DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ignored) {
            // Nada.
        }
        return null;
    }

    private static void putStr(JSObject o, String key, String value) {
        if (value != null && !value.trim().isEmpty()) o.put(key, value.trim());
    }

    /** Carátula reducida a 600 px como JPEG, para no mandar imágenes enormes a la página. */
    private static void putCover(JSObject o, byte[] bytes) {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
        int side = Math.max(bounds.outWidth, bounds.outHeight);
        if (side <= 0) return;
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inSampleSize = 1;
        while (side / (opts.inSampleSize * 2) >= 600) opts.inSampleSize *= 2;
        Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
        if (bmp == null) return;
        int big = Math.max(bmp.getWidth(), bmp.getHeight());
        if (big > 600) {
            float k = 600f / big;
            Bitmap scaled = Bitmap.createScaledBitmap(bmp, Math.round(bmp.getWidth() * k), Math.round(bmp.getHeight() * k), true);
            if (scaled != bmp) bmp.recycle();
            bmp = scaled;
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        bmp.compress(Bitmap.CompressFormat.JPEG, 88, out);
        bmp.recycle();
        o.put("cover", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
    }

    private static byte[] readAll(InputStream in, int max) throws java.io.IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0 && out.size() < max) out.write(buf, 0, n);
        return out.toByteArray();
    }
}
