package com.ggobp.stvorhy

import android.content.res.Configuration
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.FrameMetrics
import android.view.View
import android.view.Window
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding
import kotlin.math.roundToInt

class MainActivity : TauriActivity() {
  private var studioView: WebView? = null
  private var separation: AutoCloseable? = null
  private var compute: ComputeChannel? = null
  private var fontScale = 1f
  private var drawListener: Window.OnFrameMetricsAvailableListener? = null

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (!hasFocus) {
      stopDrawSample()
      return
    }
    // Native pickers can restore the system's light theme over our dark surface.
    styleSystemBars()
    if (drawListener != null || !window.decorView.isHardwareAccelerated) return
    val sample = DrawSample()
    val listener = object : Window.OnFrameMetricsAvailableListener {
      override fun onFrameMetricsAvailable(source: Window, metrics: FrameMetrics, dropped: Int) {
        if (this !== drawListener) return
        sample.record(metrics.getMetric(FrameMetrics.COMMAND_ISSUE_DURATION),
            metrics.getMetric(FrameMetrics.FIRST_DRAW_FRAME) == 1L)
        if (!sample.finished) return
        stopDrawSample()
        if (!sample.slow || !hasWindowFocus()) return
        // Only freeze the two continuously composited layers in the instrument.
        // Never pause the WebView, input feedback, pitch cursor or audio clock.
        studioView?.evaluateJavascript("""
          (() => {
            if (location.origin !== 'https://tauri.localhost' ||
                !document.head || document.getElementById('studio-slow-draw')) return
            const style = document.createElement('style')
            style.id = 'studio-slow-draw'
            style.textContent = '.instrument .silk, .instrument .silk-stream { animation-play-state: paused !important }'
            document.head.appendChild(style)
          })()
        """.trimIndent(), null)
      }
    }
    window.addOnFrameMetricsAvailableListener(listener, Handler(Looper.getMainLooper()))
    drawListener = listener
  }

  private fun stopDrawSample() {
    val listener = drawListener ?: return
    drawListener = null
    window.removeOnFrameMetricsAvailableListener(listener)
  }

  override fun onDestroy() {
    separation?.close()
    compute?.close()
    super.onDestroy()
  }

  override fun onPause() {
    stopDrawSample()
    super.onPause()
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webView.setBackgroundColor(Color.rgb(14, 16, 17))
    allowStudioIsolation(webView)
    separation?.close()
    compute?.close()
    separation = attachSeparation(webView, "https://tauri.localhost/")
    compute = ComputeChannel.attach(webView, "https://tauri.localhost/")
    studioView = webView
    fontScale = resources.configuration.fontScale
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    // With fontScale handled in this activity, WebView keeps its original
    // text zoom on some Android versions. Honour changes without a reload.
    if (fontScale != newConfig.fontScale) {
      fontScale = newConfig.fontScale
      studioView?.settings?.textZoom = (fontScale * 100).roundToInt()
    }
  }

  private fun styleSystemBars() {
    WindowCompat.getInsetsController(window, window.decorView).apply {
      isAppearanceLightStatusBars = false
      isAppearanceLightNavigationBars = false
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)

    // Some WebViews omit the three-button navigation bar from CSS safe areas.
    // Keep the entire transport inside the usable area and consume these insets
    // once. The keyboard and the navigation bar overlap on most devices.
    val content = findViewById<View>(android.R.id.content)
    content.setBackgroundColor(Color.rgb(14, 16, 17))
    styleSystemBars()
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val bars = WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
      val occupied = bars or WindowInsetsCompat.Type.ime()
      val safe = insets.getInsets(occupied)
      view.updatePadding(left = safe.left, top = safe.top, right = safe.right, bottom = safe.bottom)
      WindowInsetsCompat.Builder(insets)
        .setInsets(occupied, Insets.NONE)
        .setInsetsIgnoringVisibility(bars, Insets.NONE)
        .build()
    }
    ViewCompat.requestApplyInsets(content)
  }
}
