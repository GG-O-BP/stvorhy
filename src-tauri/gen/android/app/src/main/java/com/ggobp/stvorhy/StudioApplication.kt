package com.ggobp.stvorhy

import android.app.Application
import android.util.Log
import android.webkit.WebView
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import androidx.webkit.WebViewOutcomeReceiver
import androidx.webkit.WebViewStartUpConfig
import androidx.webkit.WebViewStartUpResult
import androidx.webkit.WebViewStartupException
import java.util.concurrent.Executors

class StudioApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        // The inference process must never open the app WebView profile.
        if (android.os.Build.VERSION.SDK_INT < 28 || getProcessName() != packageName) return
        // Overlap provider loading with the native runtime. Never hold up
        // Activity creation waiting for a callback on its own main looper.
        val loader = Executors.newSingleThreadExecutor()
        try {
            WebViewCompat.startUpWebView(this, WebViewStartUpConfig.Builder(loader).build(),
                object : WebViewOutcomeReceiver<WebViewStartUpResult, WebViewStartupException> {
                    override fun onResult(result: WebViewStartUpResult) {
                        loader.shutdown()
                        if (BuildConfig.DEBUG) {
                            Log.d("StudioWeb", "UI ms ${result.totalTimeInUiThreadMillis}, max ${result.maxTimePerTaskInUiThreadMillis}")
                        }
                    }
                    override fun onError(error: WebViewStartupException) {
                        loader.shutdown()
                        Log.w("StudioWeb", "Provider startup unavailable")
                    }
                })
        } catch (_: RuntimeException) {
            loader.shutdown()
        }
    }
}

// Applies to both WebViews in the local profile. Only our packaged HTTPS
// origin may use isolated APIs, never a dev server, file URL or wildcard.
internal fun allowStudioIsolation(view: WebView) {
    if (BuildConfig.DEBUG) return
    try {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE) &&
            WebViewFeature.isFeatureSupported(WebViewFeature.CROSS_ORIGIN_ISOLATED_ALLOWLIST)) {
            val profile = WebViewCompat.getProfile(view)
            val local = setOf("https://tauri.localhost")
            if (profile.crossOriginIsolatedAllowlist != local) profile.setCrossOriginIsolatedAllowlist(local)
        }
    } catch (_: RuntimeException) {
        // The JS capability check keeps using non-shared PCM and one WASM thread.
        Log.w("StudioWeb", "Cross-origin isolation unavailable")
    }
}
