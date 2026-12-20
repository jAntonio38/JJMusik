package app.jjmusik.reproductor;

import android.Manifest;
import android.bluetooth.BluetoothA2dp;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.content.Context;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.media.MediaRouter;
import android.os.Build;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.lang.reflect.Method;
import java.util.List;

/**
 * Datos reales de la salida de audio de Android para la pestaña "Salida":
 * a qué frecuencia mezcla el sistema, por dónde sale el sonido (altavoz,
 * cable, USB, Bluetooth y su nombre) y, si hay permiso, el códec Bluetooth.
 */
@CapacitorPlugin(
    name = "AudioOut",
    permissions = { @Permission(alias = "bluetooth", strings = { Manifest.permission.BLUETOOTH_CONNECT }) }
)
public class AudioOutPlugin extends Plugin {

    private volatile BluetoothA2dp a2dp;

    @Override
    public void load() {
        super.load();
        connectA2dp();
    }

    private boolean bluetoothAllowed() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.S || getPermissionState("bluetooth") == PermissionState.GRANTED;
    }

    /** Pide a Android el perfil A2DP (audio Bluetooth) para poder leer el códec. */
    private void connectA2dp() {
        if (a2dp != null || !bluetoothAllowed()) return;
        try {
            BluetoothManager bm = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
            BluetoothAdapter adapter = bm != null ? bm.getAdapter() : null;
            if (adapter == null) return;
            adapter.getProfileProxy(
                getContext(),
                new BluetoothProfile.ServiceListener() {
                    @Override
                    public void onServiceConnected(int profile, BluetoothProfile proxy) {
                        if (profile == BluetoothProfile.A2DP) a2dp = (BluetoothA2dp) proxy;
                    }

                    @Override
                    public void onServiceDisconnected(int profile) {
                        if (profile == BluetoothProfile.A2DP) a2dp = null;
                    }
                },
                BluetoothProfile.A2DP
            );
        } catch (Throwable ignored) {
            // Sin Bluetooth: no pasa nada.
        }
    }

    @PluginMethod
    public void requestBluetooth(PluginCall call) {
        if (bluetoothAllowed()) {
            connectA2dp();
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("bluetooth", call, "bluetoothResult");
    }

    @PermissionCallback
    private void bluetoothResult(PluginCall call) {
        boolean granted = bluetoothAllowed();
        if (granted) connectA2dp();
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        call.resolve(ret);
    }

    @PluginMethod
    public void getInfo(PluginCall call) {
        JSObject ret = new JSObject();
        AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        if (am == null) {
            call.resolve(ret);
            return;
        }

        // Frecuencia y búfer a los que trabaja el mezclador de Android.
        ret.put("mixerRate", parseInt(am.getProperty(AudioManager.PROPERTY_OUTPUT_SAMPLE_RATE)));
        ret.put("mixerFrames", parseInt(am.getProperty(AudioManager.PROPERTY_OUTPUT_FRAMES_PER_BUFFER)));
        ret.put("volume", am.getStreamVolume(AudioManager.STREAM_MUSIC));
        ret.put("volumeMax", am.getStreamMaxVolume(AudioManager.STREAM_MUSIC));

        // Por dónde sale la música ahora (la "ruta" de audio en vivo del sistema).
        try {
            MediaRouter router = (MediaRouter) getContext().getSystemService(Context.MEDIA_ROUTER_SERVICE);
            MediaRouter.RouteInfo route = router != null ? router.getSelectedRoute(MediaRouter.ROUTE_TYPE_LIVE_AUDIO) : null;
            if (route != null) {
                CharSequence name = route.getName(getContext());
                ret.put("routeName", name != null ? name.toString() : "");
                ret.put("routeIsBluetooth", route.getDeviceType() == MediaRouter.RouteInfo.DEVICE_TYPE_BLUETOOTH);
            }
        } catch (Throwable ignored) {
            // Sin ruta.
        }

        // Dispositivos de salida conectados, el de mayor prioridad primero.
        JSArray devices = new JSArray();
        AudioDeviceInfo best = null;
        int bestRank = -1;
        for (AudioDeviceInfo d : am.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
            int rank = rank(d.getType());
            if (rank < 0) continue;
            JSObject o = new JSObject();
            o.put("type", typeName(d.getType()));
            o.put("name", d.getProductName() != null ? d.getProductName().toString() : "");
            devices.put(o);
            if (rank > bestRank) {
                bestRank = rank;
                best = d;
            }
        }
        ret.put("devices", devices);
        if (best != null) {
            JSObject o = new JSObject();
            o.put("type", typeName(best.getType()));
            o.put("name", best.getProductName() != null ? best.getProductName().toString() : "");
            JSArray rates = new JSArray();
            for (int r : best.getSampleRates()) rates.put(r);
            o.put("sampleRates", rates);
            JSArray encodings = new JSArray();
            for (int e : best.getEncodings()) encodings.put(e);
            o.put("encodings", encodings);
            ret.put("device", o);
        }

        ret.put("bluetoothPermission", bluetoothAllowed());
        JSObject codec = readCodec();
        if (codec != null) ret.put("codec", codec);
        call.resolve(ret);
    }

    /** El códec Bluetooth en uso (LDAC, aptX, AAC, SBC...). Usa reflexión: no todos los Android lo exponen. */
    private JSObject readCodec() {
        BluetoothA2dp proxy = a2dp;
        if (proxy == null || !bluetoothAllowed()) return null;
        try {
            List<BluetoothDevice> connected = proxy.getConnectedDevices();
            if (connected.isEmpty()) return null;
            BluetoothDevice device = connected.get(0);
            Method getStatus = BluetoothA2dp.class.getMethod("getCodecStatus", BluetoothDevice.class);
            Object status = getStatus.invoke(proxy, device);
            if (status == null) return null;
            Object config = status.getClass().getMethod("getCodecConfig").invoke(status);
            if (config == null) return null;
            Class<?> c = config.getClass();
            JSObject o = new JSObject();
            o.put("type", (int) c.getMethod("getCodecType").invoke(config));
            o.put("sampleRate", (int) c.getMethod("getSampleRate").invoke(config));
            o.put("bitsPerSample", (int) c.getMethod("getBitsPerSample").invoke(config));
            o.put("channelMode", (int) c.getMethod("getChannelMode").invoke(config));
            o.put("specific1", (long) c.getMethod("getCodecSpecific1").invoke(config));
            String name = device.getName();
            o.put("device", name != null ? name : "");
            return o;
        } catch (Throwable e) {
            return null;
        }
    }

    private static int parseInt(String s) {
        try {
            return s != null ? Integer.parseInt(s) : 0;
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    /** Prioridad con la que Android suele mandar la música a cada tipo de salida. */
    private static int rank(int type) {
        switch (type) {
            case AudioDeviceInfo.TYPE_BLE_HEADSET:
            case AudioDeviceInfo.TYPE_BLE_SPEAKER:
            case AudioDeviceInfo.TYPE_BLE_BROADCAST:
                return 6;
            case AudioDeviceInfo.TYPE_BLUETOOTH_A2DP:
                return 5;
            case AudioDeviceInfo.TYPE_USB_HEADSET:
            case AudioDeviceInfo.TYPE_USB_DEVICE:
            case AudioDeviceInfo.TYPE_USB_ACCESSORY:
                return 4;
            case AudioDeviceInfo.TYPE_WIRED_HEADPHONES:
            case AudioDeviceInfo.TYPE_WIRED_HEADSET:
            case AudioDeviceInfo.TYPE_LINE_ANALOG:
            case AudioDeviceInfo.TYPE_LINE_DIGITAL:
            case AudioDeviceInfo.TYPE_AUX_LINE:
                return 3;
            case AudioDeviceInfo.TYPE_HDMI:
            case AudioDeviceInfo.TYPE_HDMI_ARC:
            case AudioDeviceInfo.TYPE_HDMI_EARC:
            case AudioDeviceInfo.TYPE_DOCK:
                return 2;
            case AudioDeviceInfo.TYPE_BUILTIN_SPEAKER:
                return 1;
            default:
                return -1;
        }
    }

    private static String typeName(int type) {
        switch (type) {
            case AudioDeviceInfo.TYPE_BLE_HEADSET:
            case AudioDeviceInfo.TYPE_BLE_SPEAKER:
            case AudioDeviceInfo.TYPE_BLE_BROADCAST:
                return "ble";
            case AudioDeviceInfo.TYPE_BLUETOOTH_A2DP:
                return "bluetooth";
            case AudioDeviceInfo.TYPE_USB_HEADSET:
            case AudioDeviceInfo.TYPE_USB_DEVICE:
            case AudioDeviceInfo.TYPE_USB_ACCESSORY:
                return "usb";
            case AudioDeviceInfo.TYPE_WIRED_HEADPHONES:
            case AudioDeviceInfo.TYPE_WIRED_HEADSET:
            case AudioDeviceInfo.TYPE_LINE_ANALOG:
            case AudioDeviceInfo.TYPE_LINE_DIGITAL:
            case AudioDeviceInfo.TYPE_AUX_LINE:
                return "wired";
            case AudioDeviceInfo.TYPE_HDMI:
            case AudioDeviceInfo.TYPE_HDMI_ARC:
            case AudioDeviceInfo.TYPE_HDMI_EARC:
            case AudioDeviceInfo.TYPE_DOCK:
                return "hdmi";
            case AudioDeviceInfo.TYPE_BUILTIN_SPEAKER:
                return "speaker";
            default:
                return "other";
        }
    }
}
