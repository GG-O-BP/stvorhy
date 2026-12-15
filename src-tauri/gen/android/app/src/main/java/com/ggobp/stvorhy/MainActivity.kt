package com.ggobp.stvorhy

import android.graphics.Color
import android.os.Bundle
import android.view.View
import androidx.activity.enableEdgeToEdge
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)

    // Some WebViews omit the three-button navigation bar from CSS safe areas.
    // Keep the entire transport inside the usable area and consume these insets
    // once. The keyboard and the navigation bar overlap on most devices.
    val content = findViewById<View>(android.R.id.content)
    content.setBackgroundColor(Color.rgb(27, 32, 34))
    WindowCompat.getInsetsController(window, content).apply {
      isAppearanceLightStatusBars = false
      isAppearanceLightNavigationBars = false
    }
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
