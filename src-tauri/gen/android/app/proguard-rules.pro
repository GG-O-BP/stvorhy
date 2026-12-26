# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile
-keep class com.ggobp.stvorhy.VideoPlugin { *; }
-keep class com.ggobp.stvorhy.VideoArgs { *; }
-keep class com.ggobp.stvorhy.ProcessingPlugin { *; }
-keep class com.ggobp.stvorhy.ProcessingArgs { *; }
-keep class com.ggobp.stvorhy.MicrophonePlugin { *; }
-keep class com.ggobp.stvorhy.MicrophoneArgs { *; }
-keep class com.yausername.youtubedl_android.** { *; }

# When yt-dlp first unpacks Python, Commons Compress creates ZIP extra fields
# with Class.newInstance(). R8 must retain their public no-argument constructors.
-keep,allowobfuscation class org.apache.commons.compress.archivers.zip.* implements org.apache.commons.compress.archivers.zip.ZipExtraField {
    public <init>();
}
-keep class ai.onnxruntime.** { *; }

# Commons Compress 1.28 references optional XZ/Zstandard streams. yt-dlp
# unpacks a deflate ZIP. Keep missing-class errors enabled for all other APIs.
-dontwarn com.github.luben.zstd.ZstdInputStream
-dontwarn org.tukaani.xz.MemoryLimitException
-dontwarn org.tukaani.xz.SingleXZInputStream
-dontwarn org.tukaani.xz.XZInputStream
-keep class com.ggobp.stvorhy.SeparationService { *; }
-keep class com.ggobp.stvorhy.ComputeChannel { *; }
