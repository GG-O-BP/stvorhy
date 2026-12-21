package com.ggobp.stvorhy

import android.Manifest
import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import java.nio.FloatBuffer
import android.annotation.SuppressLint
import android.app.Activity
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.util.Base64
import android.util.Log
import androidx.appcompat.app.AppCompatActivity
import app.tauri.PermissionState
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicReference

@InvokeArg
class MicrophoneArgs {
    lateinit var packets: Channel
    var device: String = ""
}

// WebView getUserMedia can register an Android communication output device
// even with all audio processing disabled. Only route this AudioRecord input.
@TauriPlugin(permissions = [Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = "mic")])
class MicrophonePlugin(activity: Activity) : Plugin(activity) {
    private val audio = activity.getSystemService(AudioManager::class.java)
    private val capture = Executors.newSingleThreadExecutor()
    private val active = AtomicReference<Channel?>()
    @Volatile private var stopped = false

    private external fun openOboe(device: Int, raw: Boolean): Long
    private external fun readOboe(handle: Long, bytes: ByteArray, device: Int): Int
    private external fun closeOboe(handle: Long)
    private val nativeInput by lazy {
        android.os.Build.VERSION.SDK_INT >= 28 &&
            runCatching { System.loadLibrary("stvorhy_capture") }.isSuccess
    }
    private val inference = Executors.newSingleThreadExecutor()
    private val model by lazy {
        val env = OrtEnvironment.getEnvironment()
        env.setTelemetry(false)
        OrtSession.SessionOptions().use { options ->
            options.setIntraOpNumThreads(1)
            options.addXnnpack(mapOf("intra_op_num_threads" to "1"))
            env.createSession(activity.assets.open("timbre.onnx").use { it.readBytes() }, options)
        }
    }
    private var session: OrtSession? = null
    private var inferenceStarted = false
    @Command
    @Synchronized
    fun timbre(invoke: Invoke) {
        if (inference.isShutdown) return invoke.reject("XNNPACK")
        inferenceStarted = true
        inference.execute {
            try {
                val input = invoke.getArgs().getJSONArray("features")
                require(input.length() == 9 * 512)
                val bins = FloatBuffer.wrap(FloatArray(input.length()) { input.getDouble(it).toFloat() })
                val network = model
                session = network
                OnnxTensor.createTensor(OrtEnvironment.getEnvironment(), bins, longArrayOf(1, 9, 512)).use { x ->
                    network.run(mapOf("magnitudes" to x)).use { result ->
                        val values = (result[0] as OnnxTensor).floatBuffer
                        invoke.resolve(JSObject().put("belt", values.get(0).toDouble()).put("breathy", values.get(1).toDouble()))
                    }
                }
            } catch (e: Exception) {
                invoke.reject("XNNPACK")
            } catch (e: LinkageError) {
                invoke.reject("XNNPACK")
            }
        }
    }

    // Changes to the playback path also invalidate a round-trip check.
    // No names, device addresses or identifiers leave this callback.
    @Volatile private var watcher: Channel? = null
    private var lastRoute: Int? = null
    private var lastSelection: String? = null
    private var available = emptySet<Int>()
    private fun ports() = audio.getDevices(AudioManager.GET_DEVICES_ALL).map { it.id }.toSet()
    private val routes = object : AudioDeviceCallback() {
        private fun refresh() {
            val next = ports()
            if (available != next) {
                available = next
                watcher?.send(JSObject().put("changed", true))
            }
        }
        override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>) = refresh()
        override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>) = refresh()
    }

    @Command
    @Synchronized
    fun watch(invoke: Invoke) {
        if (capture.isShutdown) return invoke.reject("마이크 입력을 중단했습니다.")
        val channel = invoke.parseArgs(MicrophoneArgs::class.java).packets
        if (watcher == null) {
            available = ports()
            audio.registerAudioDeviceCallback(routes, Handler(Looper.getMainLooper()))
        }
        watcher = channel
        invoke.resolve()
    }

    private fun inputs() = audio.getDevices(AudioManager.GET_DEVICES_INPUTS).filter {
        when (it.type) {
            AudioDeviceInfo.TYPE_BUILTIN_MIC, AudioDeviceInfo.TYPE_WIRED_HEADSET,
            AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_USB_DEVICE,
            AudioDeviceInfo.TYPE_USB_ACCESSORY, AudioDeviceInfo.TYPE_LINE_ANALOG -> true
            else -> false
        }
    }.sortedBy { it.type == AudioDeviceInfo.TYPE_BUILTIN_MIC }

    @Command
    fun devices(invoke: Invoke) {
        invoke.resolveObject(inputs().map {
            val label = when (it.type) {
                AudioDeviceInfo.TYPE_BUILTIN_MIC -> "내장 마이크"
                AudioDeviceInfo.TYPE_WIRED_HEADSET -> "유선 마이크"
                else -> it.productName.toString()
            }
            mapOf("deviceId" to "android:${it.id}", "label" to label)
        })
    }

    @Command
    fun start(invoke: Invoke) {
        if (getPermissionState("mic") != PermissionState.GRANTED) {
            requestPermissionForAlias("mic", invoke, "openInput")
        } else openInput(invoke)
    }

    @PermissionCallback
    @Synchronized
    fun openInput(invoke: Invoke) {
        if (getPermissionState("mic") != PermissionState.GRANTED) {
            return invoke.reject("마이크 권한을 허용해 주세요.")
        }
        if (stopped || capture.isShutdown) return invoke.reject("마이크 입력을 중단했습니다.")
        val args = invoke.parseArgs(MicrophoneArgs::class.java)
        active.set(args.packets)
        capture.execute { record(invoke, args) }
    }

    @SuppressLint("MissingPermission")
    private fun record(invoke: Invoke, args: MicrophoneArgs) {
        Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO)
        val channel = args.packets
        var recorder: AudioRecord? = null
        var started = false
        try {
            val inputs = inputs()
            val input = if (args.device.startsWith("android:")) {
                inputs.find { "android:${it.id}" == args.device }
            } else inputs.firstOrNull()
            requireNotNull(input) { "선택한 마이크가 없습니다. 환경 설정에서 입력을 확인하세요." }
            val rate = 48000
            val format = AudioFormat.CHANNEL_IN_MONO
            val encoding = AudioFormat.ENCODING_PCM_16BIT
            val bytes = ByteArray(2 * rate / 50) // 20 ms, little-endian PCM
            val source = if (audio.getProperty(AudioManager.PROPERTY_SUPPORT_AUDIO_SOURCE_UNPROCESSED) == "true") {
                MediaRecorder.AudioSource.UNPROCESSED
            } else MediaRecorder.AudioSource.VOICE_RECOGNITION
            val handle = if (nativeInput && active.get() === channel)
                openOboe(input.id, source == MediaRecorder.AudioSource.UNPROCESSED) else 0L
            if (handle != 0L) {
                try {
                    check(active.get() === channel)
                    if (lastRoute != null && lastRoute != input.id && lastSelection == args.device) {
                        watcher?.send(JSObject().put("changed", true))
                    }
                    lastRoute = input.id
                    lastSelection = args.device
                    invoke.resolve()
                    started = true
                    while (active.get() === channel) {
                        val count = readOboe(handle, bytes, input.id)
                        if (active.get() !== channel) break
                        check(count > 0)
                        channel.send(JSObject().put("pcm", Base64.encodeToString(bytes, 0, count, Base64.NO_WRAP)))
                    }
                } finally {
                    closeOboe(handle)
                }
                return
            }
            val minimum = AudioRecord.getMinBufferSize(rate, format, encoding)
            recorder = AudioRecord.Builder()
                .setAudioSource(source)
                .setAudioFormat(AudioFormat.Builder().setSampleRate(rate)
                    .setChannelMask(format).setEncoding(encoding).build())
                .setBufferSizeInBytes(maxOf(minimum * 2, bytes.size * 4))
                .build()
            check(active.get() === channel && recorder.setPreferredDevice(input))
            recorder.startRecording()
            check(recorder.recordingState == AudioRecord.RECORDSTATE_RECORDING)
            invoke.resolve()
            started = true
            while (active.get() === channel) {
                val count = recorder.read(bytes, 0, bytes.size, AudioRecord.READ_BLOCKING)
                check(count > 0)
                if (active.get() !== channel) break
                val route = recorder.routedDevice
                check(route?.type != AudioDeviceInfo.TYPE_BLUETOOTH_SCO && route?.type != AudioDeviceInfo.TYPE_BLE_HEADSET)
                if (route != null && route.id != lastRoute) {
                    if (lastRoute != null && lastSelection == args.device) {
                        watcher?.send(JSObject().put("changed", true))
                    }
                    lastRoute = route.id
                }
                lastSelection = args.device
                channel.send(JSObject().put("pcm", Base64.encodeToString(bytes, 0, count, Base64.NO_WRAP)))
            }
        } catch (e: Exception) {
            Log.e("Microphone", "Input failed", e)
            val message = "마이크를 사용할 수 없습니다. 연결과 입력 설정을 확인하세요."
            if (!started) invoke.reject(message)
            else if (active.get() === channel) channel.send(JSObject().put("error", message))
        } finally {
            recorder?.release()
            active.compareAndSet(channel, null)
        }
    }

    @Command
    fun stop(invoke: Invoke) {
        val current = active.get()
        if (current?.id == invoke.getArgs().getLong("token")) active.compareAndSet(current, null)
        invoke.resolve()
    }

    override fun onResume(activity: AppCompatActivity) {
        stopped = false
    }

    override fun onStop(activity: AppCompatActivity) {
        stopped = true
        val previous = active.getAndSet(null)
        previous?.send(JSObject().put("ended", true))
    }

    @Synchronized
    override fun onDestroy(activity: AppCompatActivity) {
        if (capture.isShutdown) return
        stopped = true
        if (watcher != null) audio.unregisterAudioDeviceCallback(routes)
        watcher = null
        active.set(null)
        capture.shutdown()
        if (inferenceStarted) inference.execute { session?.close() }
        inference.shutdown()
    }
}
