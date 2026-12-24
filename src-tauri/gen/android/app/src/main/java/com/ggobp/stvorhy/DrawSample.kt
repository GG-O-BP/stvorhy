package com.ggobp.stvorhy

// A short sample per foreground entry. Single slow frames (e.g. creating a
// surface) and several isolated spikes must not switch off decorative motion.
internal class DrawSample {
  private var remaining = 60
  private var consecutive = 0
  val slow get() = consecutive >= 3
  val finished get() = slow || remaining == 0

  fun record(commandNanos: Long, firstDraw: Boolean) {
    if (finished) return
    remaining--
    consecutive = if (!firstDraw && commandNanos >= 300_000_000L) consecutive + 1 else 0
  }
}
