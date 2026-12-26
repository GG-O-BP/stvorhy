package com.ggobp.stvorhy

import android.content.*
import android.os.*
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

// Only the two local top-level application documents may request inference.
internal fun attachSeparation(view: WebView, page: String): AutoCloseable? {
    if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) ||
        !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_ARRAY_BUFFER)) return null
    val channel = SeparationChannel(view.context)
    WebViewCompat.addWebMessageListener(view, "StvorhySeparation", setOf("https://tauri.localhost")) {
            _, message, _, mainFrame, reply ->
        val current = view.url?.substringBefore('?')?.substringBefore('#')
        if (mainFrame && (current == page ||
                page == "https://tauri.localhost/" && current == page + "index.html"))
            channel.receive(message, reply)
        else reply.postMessage("failed")
    }
    return channel
}

private class SeparationChannel(private val context: Context) : AutoCloseable {
    private val main = Handler(Looper.getMainLooper())
    private var child: Child? = null
    private var pending: JavaScriptReplyProxy? = null
    private val timeout = Runnable { failed() }
    private var closed = false

    private inner class Child(private val mode: String) : ServiceConnection {
        var bound = false
        lateinit var service: Messenger
        val replies = Messenger(Handler(main.looper) { message ->
            if (child === this) {
                if (message.what == FAILED_NERI) failed()
                else {
                    main.removeCallbacks(timeout)
                    val reply = pending
                    pending = null
                    if (message.what == READ_NERI)
                        reply?.postMessage(requireNotNull(message.data.getByteArray("pcm")))
                    else reply?.postMessage("ok")
                }
            }
            true
        })
        fun send(op: Message) {
            op.replyTo = replies
            service.send(op)
        }
        override fun onServiceConnected(name: ComponentName, binder: IBinder) {
            if (child !== this) return
            try {
                service = Messenger(binder)
                send(Message.obtain(null, OPEN_NERI, if (mode == "open") 4 else 1, if (mode == "cpu") 0 else 1))
            } catch (_: Exception) { failed() }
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
            if (message.type == WebMessageCompat.TYPE_STRING && message.data == "close") {
                reset()
                return
            }
            check(pending == null)
            pending = reply
            // Bound setup and transfer stalls. Native inference can take
            // longer on CPU. Cancel still unbinds immediately and a process
            // exit still reaches the client through onServiceDisconnected.
            if (message.type != WebMessageCompat.TYPE_STRING || message.data != "run")
                main.postDelayed(timeout, 300_000)
            if (message.type == WebMessageCompat.TYPE_ARRAY_BUFFER) {
                val part = message.arrayBuffer
                require(part.size in 1..NERI_CHUNK)
                child!!.send(Message.obtain(null, WRITE_NERI).apply { data.putByteArray("pcm", part) })
            } else when (val op = message.data!!) {
                "open", "serial", "cpu" -> {
                    check(child == null)
                    val client = Child(op)
                    child = client
                    client.bound = context.bindService(Intent(context, SeparationService::class.java), client,
                        Context.BIND_AUTO_CREATE or Context.BIND_NOT_FOREGROUND)
                    check(client.bound)
                }
                "run" -> child!!.send(Message.obtain(null, RUN_NERI))
                "read" -> child!!.send(Message.obtain(null, READ_NERI))
                else -> error("Unknown request")
            }
        } catch (_: Exception) {
            failed()
        } catch (_: OutOfMemoryError) {
            failed()
        }
    }
    private fun failed() {
        val reply = pending
        reset()
        reply?.postMessage("failed")
    }
    private fun reset() {
        main.removeCallbacks(timeout)
        pending = null
        val client = child
        child = null
        if (client?.bound == true) context.unbindService(client)
    }
    override fun close() {
        closed = true
        reset()
    }
}
