package app.stvorhy.miditest;

import android.media.midi.MidiDeviceService;
import android.media.midi.MidiDeviceStatus;
import android.media.midi.MidiReceiver;
import android.os.Handler;
import android.os.Looper;
import java.io.IOException;

// An independent Android test instrument. Send no data outside this virtual device.
public final class LessonKeys extends MidiDeviceService {
    private final Handler loop = new Handler(Looper.getMainLooper());
    private boolean playing;

    @Override public MidiReceiver[] onGetInputPortReceivers() {
        return new MidiReceiver[0];
    }

    @Override public void onDeviceStatusChanged(MidiDeviceStatus status) {
        boolean open = status.getOutputPortOpenCount(0) > 0;
        if (playing == open) return;
        playing = open;
        loop.removeCallbacksAndMessages(null);
        if (!open) return;
        // Deliberately split the first note, interleave a clock tick, use
        // running status for G4, then lift both fingers while holding damper.
        // Repeat during one sustained pedal. UI Automator on a translated
        // ABI can take longer than a single note to read a full WebView.
        for (int onset : new int[]{1100, 6100, 11100, 16100}) {
            loop.postDelayed(() -> send(0x90, 60), onset);
            loop.postDelayed(() -> send(0xf8, 100, 67, 90, 0xb0, 64, 127), onset + 60);
            loop.postDelayed(() -> send(0x80, 60, 0, 67, 0), onset + 300);
        }
        loop.postDelayed(() -> send(0xb0, 64, 0), 21800);
    }

    private void send(int... events) {
        byte[] data = new byte[events.length];
        for (int i = 0; i < data.length; i++) data[i] = (byte) events[i];
        try {
            getOutputPortReceivers()[0].send(data, 0, data.length);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    @Override public void onDestroy() {
        loop.removeCallbacksAndMessages(null);
        super.onDestroy();
    }
}
