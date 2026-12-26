package com.ggobp.stvorhy

import android.annotation.SuppressLint
import android.app.ActivityManager
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.webkit.WebMessage
import android.webkit.WebMessagePort
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject

// ORT fixes the WASM thread pool at initialization. Sample the device once
// per job and communicate only a restriction, never the raw device readings.
internal fun preferSerialAnalysis(context: Context): Boolean = runCatching {
    val activity = context.getSystemService(ActivityManager::class.java)
    val memory = ActivityManager.MemoryInfo().also(activity::getMemoryInfo)
    val power = context.getSystemService(PowerManager::class.java)
    activity.isLowRamDevice || memory.lowMemory || power.isPowerSaveMode ||
        (Build.VERSION.SDK_INT >= 29 && power.currentThermalStatus >= PowerManager.THERMAL_STATUS_MODERATE)
}.getOrDefault(true)

// Dedicated worker owner for the lifetime of one foreground job. Wry pauses
// the Activity WebView on every app switch. This WebView has no Activity,
// window, UI, Tauri bridge or access to an external origin.
internal class ProcessingHost(
    context: Context,
    private val exports: ExportStore,
    private val token: String,
    private val status: (JSONObject) -> Unit,
) {
    private val main = Handler(Looper.getMainLooper())
    private var control: WebMessagePort? = null
    private val engine = WebView(context)
    private val origin = Uri.parse("https://tauri.localhost")
    private val page = "$origin/processing.html"
    private val separation = attachSeparation(engine, page)
    private val compute = ComputeChannel.attach(engine, page)

    @SuppressLint("SetJavaScriptEnabled")
    fun connect(studio: RustWebView) {
        require(studio.url?.startsWith("$origin/") == true)
        allowStudioIsolation(engine)
        val id = studio.id
        val ports = engine.createWebMessageChannel()
        val commands = engine.createWebMessageChannel()
        control = commands[0]
        commands[0].setWebMessageCallback(object : WebMessagePort.WebMessageCallback() {
            override fun onMessage(port: WebMessagePort, message: WebMessage) {
                if (control == null) return
                val args = runCatching { JSONObject(requireNotNull(message.data)) }.getOrNull() ?: return
                if (args.has("operation")) {
                    exports.command(args.put("token", token)) { ok ->
                        main.post { control?.postMessage(WebMessage(if (ok) "ok" else "error")) }
                    }
                } else status(args)
            }
        })
        engine.settings.apply {
            domStorageEnabled = true
            javaScriptEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
            blockNetworkLoads = true
        }
        engine.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
                val url = request.url
                val path = url.path.orEmpty()
                if (request.method == "GET" && url.scheme == origin.scheme && url.authority == origin.authority &&
                    (url.toString() == page || path.startsWith("/assets/") ||
                        path.startsWith("/models/") || path.startsWith("/runtime/"))) {
                    // Use the same offline, versioned asset bundle as the app.
                    try {
                        Rust.handleRequest(id, request, true)?.let { return it }
                    } catch (_: OutOfMemoryError) {
                        // A failed JNI byte[] allocation must reach the worker
                        // as a fetch failure, not terminate the whole Activity.
                        return WebResourceResponse("text/plain", "utf-8", 503, "Insufficient memory", emptyMap(), null)
                    }
                }
                return WebResourceResponse("text/plain", "utf-8", 404, "Not found", emptyMap(), null)
            }

            override fun onPageFinished(view: WebView, url: String) {
                if (url == page) {
                    val kind = if (preferSerialAnalysis(view.context)) "stvorhy-work-serial" else "stvorhy-work"
                    view.postWebMessage(WebMessage(kind, arrayOf(ports[1], commands[1])), origin)
                }
            }
        }
        studio.postWebMessage(WebMessage("stvorhy-$token", arrayOf(ports[0])), origin)
        engine.loadUrl(page)
    }

    fun close() {
        separation?.close()
        compute?.close()
        control?.close()
        control = null
        engine.stopLoading()
        engine.destroy()
    }
}
