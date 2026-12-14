package com.ggobp.stvorhy

import android.os.Bundle
import android.view.View
import androidx.activity.enableEdgeToEdge
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)

    // Keep the WebView's scrollable dialogs above the on-screen keyboard.
    val content = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val ime = WindowInsetsCompat.Type.ime()
      view.updatePadding(bottom = insets.getInsets(ime).bottom)
      WindowInsetsCompat.Builder(insets).setInsets(ime, Insets.NONE).build()
    }
  }
}
