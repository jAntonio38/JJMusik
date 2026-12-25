package app.jjmusik.reproductor;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.media.AudioFormat;
import android.media.AudioMixerAttributes;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Random;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class PcmTest {

    private static final int P16 = AudioFormat.ENCODING_PCM_16BIT;
    private static final int P24 = AudioFormat.ENCODING_PCM_24BIT_PACKED;
    private static final int P32 = AudioFormat.ENCODING_PCM_32BIT;
    private static final int PF = AudioFormat.ENCODING_PCM_FLOAT;

    private static byte[] bytes(ByteBuffer b) {
        byte[] x = new byte[b.remaining()];
        b.duplicate().get(x);
        return x;
    }

    private static byte[] through(byte[] in, int from, int by, int to) {
        ByteBuffer mid = Pcm.stereo(ByteBuffer.wrap(in), from, 2, by, null);
        return bytes(Pcm.stereo(mid, by, 2, to, null));
    }

    @Test
    public void ningunBitSePierdeEnElCamino() {
        byte[] r = new byte[24000];
        new Random(3).nextBytes(r);
        for (int by : new int[] { P16, P24, P32, PF }) assertArrayEquals("16 por " + by, r, through(r, P16, by, P16));
        for (int by : new int[] { P24, P32, PF }) assertArrayEquals("24 por " + by, r, through(r, P24, by, P24));
        // Los extremos: donde un redondeo malo se nota.
        ByteBuffer e = ByteBuffer.allocate(24).order(ByteOrder.LITTLE_ENDIAN);
        for (int v : new int[] { -8388608, 8388607, -1, 0, 1, -8388607, 4194304, -4194304 }) {
            e.put((byte) v);
            e.put((byte) (v >> 8));
            e.put((byte) (v >> 16));
        }
        assertArrayEquals(e.array(), through(e.array(), P24, PF, P24));
    }

    @Test
    public void elMonoSaleIgualPorLosDosLados() {
        ByteBuffer in = ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putShort((short) 1234).putShort((short) -5);
        in.flip();
        ByteBuffer out = Pcm.stereo(in, P16, 1, P16, null);
        assertEquals(8, out.remaining());
        assertEquals(1234, out.getShort());
        assertEquals(1234, out.getShort());
        assertEquals(-5, out.getShort());
        assertEquals(-5, out.getShort());
    }

    private static AudioMixerAttributes mix(int rate, int enc, boolean perfect) {
        AudioFormat f = new AudioFormat.Builder().setSampleRate(rate).setEncoding(enc).setChannelMask(AudioFormat.CHANNEL_OUT_STEREO).build();
        return new AudioMixerAttributes.Builder(f)
            .setMixerBehavior(perfect ? AudioMixerAttributes.MIXER_BEHAVIOR_BIT_PERFECT : AudioMixerAttributes.MIXER_BEHAVIOR_DEFAULT)
            .build();
    }

    @Test
    public void eligeLaSalidaQueNoTocaNada() {
        List<AudioMixerAttributes> dac = Arrays.asList(mix(44100, P32, true), mix(44100, P16, true), mix(44100, P24, true), mix(96000, P24, true), mix(192000, P32, false));
        assertEquals(P16, PurePlayer.choose(dac, 44100, 16).getFormat().getEncoding());
        assertEquals(P24, PurePlayer.choose(dac, 44100, 24).getFormat().getEncoding());
        assertEquals(96000, PurePlayer.choose(dac, 96000, 24).getFormat().getSampleRate());
        // Ni otra frecuencia ni una salida que mezcla: mejor decir que no se puede.
        assertNull(PurePlayer.choose(dac, 48000, 16));
        assertNull(PurePlayer.choose(dac, 192000, 24));
        assertNull(PurePlayer.choose(Collections.singletonList(mix(44100, P16, true)), 44100, 24));
        assertNull(PurePlayer.choose(Collections.emptyList(), 44100, 16));
    }

    @Test
    public void sabeQueCabeEnCadaEnvase() {
        assertTrue(Pcm.fits(P16, 16) && Pcm.fits(PF, 24) && Pcm.fits(P32, 32));
        assertFalse(Pcm.fits(P16, 24) || Pcm.fits(P24, 32) || Pcm.fits(PF, 32));
    }
}
