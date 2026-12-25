package com.ggobp.stvorhy

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import android.os.SharedMemory
import android.system.OsConstants
import android.util.Log
import android.webkit.WebView
import androidx.annotation.RequiresApi
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.nio.ByteBuffer

// Bound only to the packaged, top-level processing document. Binder carries
// file descriptors, never the graph, spectra or a whole song.
internal fun attachSeparation(view: WebView, page: String): AutoCloseable? {
    if (Build.VERSION.SDK_INT < 27 ||
        !canLoadTimbre(Build.SUPPORTED_ABIS, view.context.applicationInfo.nativeLibraryDir) ||
        !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) ||
        !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_ARRAY_BUFFER)) return null
    val channel = SeparationChannel(view.context)
    WebViewCompat.addWebMessageListener(view, "StvorhySeparation", setOf("https://tauri.localhost")) {
            _, message, _, mainFrame, reply ->
        if (mainFrame && view.url == page) channel.receive(message, reply)
    }
    return channel
}

@RequiresApi(27)
private class Region(size: Int) : AutoCloseable {
    val memory = SharedMemory.create("SC", size)
    val bytes: ByteBuffer = memory.mapReadWrite()
    override fun close() {
        SharedMemory.unmap(bytes)
        memory.close()
    }
}

@RequiresApi(27)
private class SeparationChannel(private val context: Context) : AutoCloseable {
    private val main = Handler(Looper.getMainLooper())
    private var model: Region? = null
    private var io: Region? = null
    private var threads = 0
    private var child: Child? = null
    private var pending: JavaScriptReplyProxy? = null
    private val timeout = Runnable { failed() }
    private var closed = false

    private inner class Child : ServiceConnection {
        var bound = false
        lateinit var service: Messenger
        val replies = Messenger(Handler(main.looper) { message ->
            if (child === this) {
                when (message.what) {
                    OPEN_SC -> {
                        model?.close()
                        model = null
                        complete()
                    }
                    RUN_SC -> {
                        io!!.bytes.limit(SC_BYTES * 2)
                        complete()
                    }
                    else -> failed()
                }
            }
            true
        })

        override fun onServiceConnected(name: ComponentName, binder: IBinder) {
            if (child !== this) return
            try {
                service = Messenger(binder)
                val open = Message.obtain(null, OPEN_SC, threads, 0)
                open.replyTo = replies
                open.data.putParcelable("model", model!!.memory)
                open.data.putParcelable("io", io!!.memory)
                service.send(open)
            } catch (_: Exception) {
                failed()
            }
        }
        override fun onServiceDisconnected(name: ComponentName) {
            if (child === this) failed()
        }
        override fun onBindingDied(name: ComponentName) = onServiceDisconnected(name)
        override fun onNullBinding(name: ComponentName) = onServiceDisconnected(name)
    }

    fun receive(message: WebMessageCompat, reply: JavaScriptReplyProxy) {
        if (closed) return
        try {
            check(pending == null)
            if (message.type == WebMessageCompat.TYPE_ARRAY_BUFFER) {
                val part = message.arrayBuffer
                require(part.size in 1..CHUNK)
                (model ?: io!!).bytes.put(part)
            } else when (val op = message.data!!) {
                "open" -> {
                    check(child == null && model!!.bytes.remaining() == 0)
                    check(model!!.memory.setProtect(OsConstants.PROT_READ))
                    await(reply)
                    val client = Child()
                    child = client
                    client.bound = context.bindService(Intent(context, SeparationService::class.java), client,
                        Context.BIND_AUTO_CREATE or Context.BIND_NOT_FOREGROUND)
                    check(client.bound)
                    return
                }
                "run" -> {
                    check(io!!.bytes.position() == SC_BYTES)
                    await(reply)
                    val client = child!!
                    client.service.send(Message.obtain(null, RUN_SC).apply { replyTo = client.replies })
                    return
                }
                "read" -> {
                    val buffer = io!!.bytes
                    require(buffer.position() >= SC_BYTES)
                    val data = ByteArray(CHUNK)
                    buffer.get(data)
                    if (!buffer.hasRemaining()) buffer.clear().limit(SC_BYTES)
                    reply.postMessage(data)
                    return
                }
                "close" -> {
                    reset()
                    return
                }
                else -> {
                    reset()
                    val (lanes, size) = op.split('/').map(String::toInt)
                    require(lanes in 1..2 && size in 1..40 * 1024 * 1024)
                    threads = lanes
                    model = Region(size)
                    io = Region(2 * SC_BYTES).also { it.bytes.limit(SC_BYTES) }
                }
            }
            reply.postMessage("ok")
        } catch (_: Exception) {
            failed(reply)
        } catch (_: OutOfMemoryError) {
            failed(reply)
        }
    }

    private fun await(reply: JavaScriptReplyProxy) {
        pending = reply
        main.postDelayed(timeout, 180_000)
    }
    private fun complete() {
        main.removeCallbacks(timeout)
        val reply = pending
        pending = null
        reply?.postMessage("ok")
    }
    private fun failed(reply: JavaScriptReplyProxy? = pending) {
        Log.w("StvorhySC", "Inference process unavailable, releasing buffers")
        reset()
        reply?.postMessage("failed")
    }
    private fun reset() {
        main.removeCallbacks(timeout)
        pending = null
        val client = child
        child = null
        if (client?.bound == true) context.unbindService(client)
        model?.close()
        model = null
        io?.close()
        io = null
    }
    override fun close() {
        closed = true
        reset()
    }
    private companion object {
        const val CHUNK = 512 * 1024
    }
}
