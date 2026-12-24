package com.ggobp.stvorhy

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DrawSampleTest {
  @Test fun isolatedStallsAndSurfaceCreationDoNotFreezeMotion() {
    val sample = DrawSample()
    for (interruption in listOf(-1L, 16_666_667L, 299_999_999L)) {
      repeat(2) { sample.record(900_000_000L, false) }
      sample.record(interruption, false)
    }
    repeat(2) { sample.record(1_000_000_000L, false) }
    sample.record(1_000_000_000L, true)
    assertFalse(sample.finished)
    repeat(2) { sample.record(300_000_000L, false) }
    assertFalse(sample.slow)
    sample.record(300_000_000L, false)
    assertTrue(sample.finished)
    assertTrue(sample.slow)
  }

  @Test fun stopSamplingHealthyWindowsAndIgnoreLateCallbacks() {
    val sample = DrawSample()
    repeat(59) { sample.record(16_666_667L, false) }
    assertFalse(sample.finished)
    sample.record(16_666_667L, false)
    assertTrue(sample.finished)
    repeat(3) { sample.record(900_000_000L, false) }
    assertFalse(sample.slow)
  }
}
