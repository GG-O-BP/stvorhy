package com.ggobp.stvorhy

// The ABI list may also advertise libraries loaded through a native bridge.
// An ARM64 ONNX initializer can terminate an x86_64 process before an
// exception can reach the caller. Only load a matching native runtime.
// Otherwise the worker runs the same local timbre model in WebAssembly.
internal fun canLoadTimbre(abis: Array<String>, nativeLibraryDir: String?): Boolean {
    val library = nativeLibraryDir?.trimEnd('/')?.substringAfterLast('/')
    return when (abis.firstOrNull()) {
        "arm64-v8a" -> library == "arm64"
        "x86_64" -> library == "x86_64"
        else -> false
    }
}
