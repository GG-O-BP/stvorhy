package com.ggobp.stvorhy

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.app.Service
import android.content.Intent
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Message
import android.os.Messenger
import android.os.Process
import android.os.SharedMemory
import android.util.Log
import androidx.annotation.RequiresApi
import java.nio.ByteOrder
import java.security.MessageDigest

internal const val OPEN_SC = 1
internal const val RUN_SC = 2
internal const val FAILED_SC = 3
internal const val SC_FRAMES = 256
internal const val SC_BYTES = 4 * 2048 * SC_FRAMES * Float.SIZE_BYTES

// This service alone runs in :separation. No WebView, storage, network or
// Activity is needed here. One session and two pinned tensors per binding.
@RequiresApi(27)
class SeparationService : Service() {
    private val thread = HandlerThread("SC-Former")
    private lateinit var session: OrtSession
    private lateinit var input: OnnxTensor
    private lateinit var output: OnnxTensor

    override fun onBind(intent: Intent): IBinder {
        thread.start()
        return Messenger(Handler(thread.looper) { message ->
            val result = try {
                when (message.what) {
                    OPEN_SC -> open(message)
                    RUN_SC -> session.run(mapOf("input" to input), mapOf("output" to output)).close()
                    else -> error("Unknown operation")
                }
                message.what
            } catch (e: Throwable) {
                Log.w("StvorhySC", "Native inference failed", e)
                FAILED_SC
            }
            try {
                message.replyTo.send(Message.obtain(null, result))
            } catch (_: android.os.RemoteException) {
                // The host has already cancelled the job.
            }
            true
        }).binder
    }

    @Suppress("DEPRECATION")
    private fun open(message: Message) {
        val threads = message.arg1
        require(threads == 1 || threads == 2)
        val env = OrtEnvironment.getEnvironment()
        val model = requireNotNull(message.data.getParcelable<SharedMemory>("model"))
        val io = requireNotNull(message.data.getParcelable<SharedMemory>("io"))
        val graph = model.mapReadOnly()
        try {
            // Only the packaged 256-frame graph may enter native ORT.
            val digest = MessageDigest.getInstance("SHA-256").apply { update(graph.duplicate()) }
                .digest().joinToString("") { "%02x".format(it) }
            require(digest == "3764c4e01780aa93da313cb330ca67f58c3d8b9f2ddd761ba90510c8d2f496c6")
            OrtSession.SessionOptions().use { options ->
                options.setIntraOpNumThreads(threads)
                options.setInterOpNumThreads(1)
                options.setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT)
                // Avoid holding the high-water arena between music blocks.
                options.setCPUArenaAllocator(false)
                options.setMemoryPatternOptimization(false)
                session = env.createSession(graph, options)
            }
        } finally {
            SharedMemory.unmap(graph)
            model.close()
        }
        val size = SC_BYTES
        require(io.size == 2 * size)
        val bytes = io.mapReadWrite()
        io.close()
        val shape = longArrayOf(1, 4, 2048, SC_FRAMES.toLong())
        fun tensor(start: Int): OnnxTensor {
            bytes.limit(start + size).position(start)
            val floats = bytes.slice().order(ByteOrder.nativeOrder()).asFloatBuffer()
            return OnnxTensor.createTensor(env, floats, shape)
        }
        input = tensor(0)
        output = tensor(size)
        Log.i("StvorhySC", "ONNX Runtime ready, frames=$SC_FRAMES threads=$threads")
    }

    override fun onUnbind(intent: Intent): Boolean {
        // Release native allocators immediately, including a blocked run()
        // when the user cancels. This process has no other components.
        Process.killProcess(Process.myPid())
        return false
    }
}
