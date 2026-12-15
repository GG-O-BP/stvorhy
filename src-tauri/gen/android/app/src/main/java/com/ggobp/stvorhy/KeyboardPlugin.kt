package com.ggobp.stvorhy

import android.app.Activity
import android.media.midi.MidiDevice
import android.media.midi.MidiDeviceInfo
import android.media.midi.MidiManager
import android.media.midi.MidiOutputPort
import android.media.midi.MidiReceiver
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.appcompat.app.AppCompatActivity
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin
import java.util.concurrent.Executor

@InvokeArg
class KeyboardArgs {
    lateinit var events: Channel
}

// A byte stream may split chords over several callbacks, omit a repeated
// status byte, or interleave clock ticks. Only piano messages reach the UI.
private class Keys(val emit: (Int, Int, Int) -> Unit) : MidiReceiver() {
    private var status = 0
    private var first = -1

    @Synchronized
    override fun onSend(msg: ByteArray, offset: Int, count: Int, timestamp: Long) {
        for (i in offset until offset + count) {
            val b = msg[i].toInt() and 255
            if (b >= 0xf8) continue // Timing/transport does not affect running status.
            if (b >= 0x80) {
                first = -1
                status = when (b and 0xf0) {
                    0x80, 0x90, 0xb0 -> b
                    else -> 0
                }
            } else if (status != 0) {
                if (first < 0) first = b
                else {
                    if ((status and 0xf0) != 0xb0 || first == 64 || first in listOf(120, 121, 123)) {
                        emit(status, first, b)
                    }
                    first = -1
                }
            }
        }
    }

    @Synchronized
    override fun onFlush() {
        status = 0
        first = -1
        for (channel in 0..15) emit(0xb0 or channel, 120, 0)
    }
}

// Android calls the sending side of a keyboard an output port. Do not open
// input ports, request Bluetooth discovery or send anything to the instrument.
@TauriPlugin
class KeyboardPlugin(activity: Activity) : Plugin(activity) {
    private val midi = activity.getSystemService(MidiManager::class.java)
    private val main = Handler(Looper.getMainLooper())
    private var current: Session? = null
    private var visible = true

    private inner class Instrument {
        var handle: MidiDevice? = null
        val ports = mutableMapOf<Int, MidiOutputPort>()
        fun close() {
            for (p in ports.values) runCatching { p.close() }
            ports.clear()
            runCatching { handle?.close() }
        }
    }

    private inner class Session(val manager: MidiManager, val events: Channel) : MidiManager.DeviceCallback() {
        val devices = mutableMapOf<Int, Instrument>()
        var serial = 0
        fun list() {
            if (current === this) events.sendObject(listOf(0) + devices.values.flatMap { it.ports.keys })
        }

        @Suppress("DEPRECATION")
        fun start() {
            if (Build.VERSION.SDK_INT >= 33) {
                val transport = MidiManager.TRANSPORT_MIDI_BYTE_STREAM
                manager.registerDeviceCallback(transport, Executor { main.post(it) }, this)
                manager.getDevicesForTransport(transport).forEach { onDeviceAdded(it) }
            } else {
                manager.registerDeviceCallback(this, main)
                manager.devices.forEach { onDeviceAdded(it) }
            }
            list()
        }

        override fun onDeviceAdded(info: MidiDeviceInfo) {
            if (current !== this || info.outputPortCount == 0 || devices.containsKey(info.id)) return
            val item = Instrument()
            devices[info.id] = item
            try {
                manager.openDevice(info, { device ->
                    if (current !== this || devices[info.id] !== item) {
                        runCatching { device?.close() }
                    } else if (device == null) {
                        devices.remove(info.id)
                        list()
                    } else {
                        item.handle = device
                        for (i in 0 until info.outputPortCount) {
                            val port = runCatching { device.openOutputPort(i) }.getOrNull() ?: continue
                            val id = ++serial
                            item.ports[id] = port
                            port.connect(Keys { cmd, note, value ->
                                main.post {
                                    if (current === this && devices[info.id] === item)
                                        events.sendObject(intArrayOf(1, id, cmd, note, value))
                                }
                            })
                        }
                        list()
                    }
                }, main)
            } catch (_: Exception) {
                devices.remove(info.id)
                item.close()
                list()
            }
        }

        override fun onDeviceRemoved(info: MidiDeviceInfo) {
            devices.remove(info.id)?.close()
            list()
        }

        fun close() {
            runCatching { manager.unregisterDeviceCallback(this) }
            for (device in devices.values) device.close()
            devices.clear()
        }
    }

    private fun stopCurrent(notify: Boolean) {
        val old = current ?: return
        current = null
        old.close()
        if (notify) old.events.sendObject(intArrayOf(4))
    }

    @Command
    fun start(invoke: Invoke) {
        val events = invoke.parseArgs(KeyboardArgs::class.java).events
        main.post {
            val manager = midi
            if (!visible || manager == null) invoke.reject("이 기기에서 MIDI 입력을 열 수 없습니다.")
            else try {
                stopCurrent(true)
                val session = Session(manager, events)
                current = session
                session.start()
                invoke.resolve()
            } catch (_: Exception) {
                stopCurrent(false)
                invoke.reject("MIDI 연결을 확인하세요.")
            }
        }
    }

    @Command
    fun stop(invoke: Invoke) {
        val id = invoke.getArgs().getLong("token")
        main.post {
            if (current?.events?.id == id) stopCurrent(false)
            invoke.resolve()
        }
    }

    override fun onResume(activity: AppCompatActivity) { visible = true }
    override fun onStop(activity: AppCompatActivity) { visible = false; stopCurrent(true) }
    override fun onDestroy(activity: AppCompatActivity) { visible = false; stopCurrent(false) }
}
