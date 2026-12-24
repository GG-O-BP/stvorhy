package com.ggobp.stvorhy

// Run on the JVM with TimbreRuntime.kt, without an Android device or microphone.
fun main() {
    val arm = arrayOf("arm64-v8a")
    val intel = arrayOf("x86_64")
    val translated = intel + arm
    check(canLoadTimbre(arm, "/app/lib/arm64"))
    check(canLoadTimbre(intel, "/app/lib/x86_64"))
    check(canLoadTimbre(translated, "/app/lib/x86_64/"))
    check(!canLoadTimbre(translated, "/app/lib/arm64"))
    check(!canLoadTimbre(arm + intel, "/app/lib/x86_64"))
    check(!canLoadTimbre(arm, "/app/lib/arm"))
    check(!canLoadTimbre(intel, "/app/lib/x86"))
    check(!canLoadTimbre(arm, null))
    check(!canLoadTimbre(arm, ""))
    check(!canLoadTimbre(emptyArray(), "/app/lib/arm64"))
    check(!canLoadTimbre(arrayOf("unknown"), "/app/lib/unknown"))
    println("Native timbre routing OK")
}
