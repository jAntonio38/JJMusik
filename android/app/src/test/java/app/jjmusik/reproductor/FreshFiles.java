package app.jjmusik.reproductor;

import androidx.core.content.FileProvider;
import java.lang.reflect.Field;
import java.util.Map;

/** FileProvider recuerda las carpetas de la app; aquí cada prueba estrena las suyas. */
final class FreshFiles {

    private FreshFiles() {}

    static void forget() throws Exception {
        Field f = FileProvider.class.getDeclaredField("sCache");
        f.setAccessible(true);
        ((Map<?, ?>) f.get(null)).clear();
    }
}
