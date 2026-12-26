package com.ggobp.stvorhy

import android.os.Build
import android.os.Handler
import android.os.Looper
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicLong

// The processing WebView has no Activity or Tauri invoke bridge. Its own
// channel and queue remain active while the foreground WebView is suspended.
internal class ComputeChannel private constructor() : AutoCloseable {
    private var serial = false
    private val scope = next.incrementAndGet()
    private val queue = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    @Volatile private var closed = false
    private external fun process(scope: Long, serial: Boolean, input: ByteArray?): ByteArray?

    private fun receive(message: WebMessageCompat, reply: JavaScriptReplyProxy) {
        if (closed) return
        val bytes = message.arrayBuffer
        if (bytes.size !in 9..32 * 1024 * 1024) return reply.postMessage("size")
        queue.execute {
            if (closed) return@execute
            val result = runCatching { process(scope, serial, bytes) }.getOrNull()
            main.post {
                if (!closed) {
                    if (result != null) reply.postMessage(result)
                    else reply.postMessage("unavailable")
                }
            }
        }
    }

    override fun close() {
        if (closed) return
        closed = true
        queue.execute { process(scope, true, null) }
        queue.shutdown()
    }

    companion object {
        private val next = AtomicLong()
        fun attach(view: WebView, page: String): ComputeChannel? {
            // Never initialize ORT through ABI translation on an emulator.
            if (!canLoadTimbre(Build.SUPPORTED_ABIS, view.context.applicationInfo.nativeLibraryDir) ||
                !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) ||
                !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_ARRAY_BUFFER)) return null
            val channel = ComputeChannel().apply { serial = preferSerialAnalysis(view.context) }
            WebViewCompat.addWebMessageListener(view, "StvorhyCompute", setOf("https://tauri.localhost")) {
                    _, message, _, mainFrame, reply ->
                val url = view.url?.substringBefore('?')?.substringBefore('#')
                if (mainFrame && (url == page || page == "https://tauri.localhost/" && url == page + "index.html") &&
                    message.type == WebMessageCompat.TYPE_ARRAY_BUFFER) {
                    channel.receive(message, reply)
                } else reply.postMessage("denied")
            }
            return channel
        }
    }
}
