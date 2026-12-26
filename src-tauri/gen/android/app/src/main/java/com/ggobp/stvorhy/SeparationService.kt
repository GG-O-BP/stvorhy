package com.ggobp.stvorhy

import android.app.Service
import android.content.Intent
import android.os.*
import android.util.Log
import java.nio.ByteBuffer
import java.nio.channels.FileChannel

internal const val OPEN_NERI = 1
internal const val WRITE_NERI = 2
internal const val RUN_NERI = 3
internal const val READ_NERI = 4
internal const val FAILED_NERI = 5
internal const val NERI_CHUNK = 256 * 1024
private const val OUTPUT_BYTES = 338247 * 4

// One stereo block at most. A process exit drops the device and all native
// allocations, including during cancellation. Binder payloads stay bounded.
class SeparationService : Service() {
    private val thread = HandlerThread("Neri")
    private val audio = ByteBuffer.allocateDirect(2 * OUTPUT_BYTES)
    private var reading = false
    private external fun loadNeri(model: ByteBuffer, threads: Int, gpu: Boolean): Boolean
    private external fun runNeri(audio: ByteBuffer): Boolean

    private fun open(threads: Int, gpu: Boolean) {
        System.loadLibrary("stvorhy_lib")
        assets.openFd("neri.bin").use { asset ->
            asset.createInputStream().use { file ->
                val model = file.channel.map(FileChannel.MapMode.READ_ONLY, asset.startOffset, asset.length)
                check(loadNeri(model, threads, gpu))
            }
        }
        audio.clear()
        reading = false
    }

    override fun onBind(intent: Intent): IBinder {
        thread.start()
        return Messenger(Handler(thread.looper) { message ->
            val result = Message.obtain(null, message.what)
            try {
                when (message.what) {
                    OPEN_NERI -> open(message.arg1, message.arg2 != 0)
                    WRITE_NERI -> {
                        val bytes = requireNotNull(message.data.getByteArray("pcm"))
                        require(!reading && bytes.size in 1..NERI_CHUNK)
                        audio.put(bytes)
                    }
                    RUN_NERI -> {
                        check(!reading && !audio.hasRemaining())
                        check(runNeri(audio))
                        audio.clear().limit(OUTPUT_BYTES)
                        reading = true
                    }
                    READ_NERI -> {
                        check(reading)
                        val bytes = ByteArray(minOf(audio.remaining(), NERI_CHUNK))
                        audio.get(bytes)
                        result.data.putByteArray("pcm", bytes)
                        if (!audio.hasRemaining()) {
                            reading = false
                            audio.clear()
                        }
                    }
                    else -> error("Unknown operation")
                }
            } catch (error: Throwable) {
                Log.w("StvorhyNeri", "Native separation failed", error)
                result.what = FAILED_NERI
            }
            try {
                message.replyTo.send(result)
            } catch (_: RemoteException) {
                // The import was cancelled.
            }
            true
        }).binder
    }
    override fun onUnbind(intent: Intent): Boolean {
        android.os.Process.killProcess(android.os.Process.myPid())
        return false
    }
}
