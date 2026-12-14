package com.ggobp.stvorhy

import android.app.Activity
import android.util.Log
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.annotation.InvokeArg
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import java.io.File

@InvokeArg
class VideoArgs { lateinit var id: String }

@TauriPlugin
class VideoPlugin(private val activity: Activity) : Plugin(activity) {
    @Command
    fun audio(invoke: Invoke) {
        val id = invoke.parseArgs(VideoArgs::class.java).id
        if (!id.matches(Regex("[-_a-zA-Z0-9]{11}"))) return invoke.reject("Invalid video ID")
        Thread {
            val folder = File(activity.cacheDir,"yt-$id")
            try {
                folder.mkdirs()
                // The Android wrapper ships an older downloader. Supply the pinned
                // zipapp from the APK before init, including on in-place updates.
                val target = File(activity.noBackupFilesDir, "youtubedl-android/yt-dlp/yt-dlp")
                target.parentFile!!.mkdirs()
                activity.assets.open("yt-dlp").use { input ->
                    target.outputStream().use { input.copyTo(it) }
                }
                YoutubeDL.init(activity)
                val req = YoutubeDLRequest("https://www.youtube.com/watch?v=$id")
                req.addOption("--ignore-config")
                req.addOption("--no-playlist")
                req.addOption("--no-progress")
                req.addOption("--max-filesize", "90M")
                req.addOption("-f", "bestaudio[ext=webm]/bestaudio/best")
                req.addOption("-o", File(folder,"track").path)
                YoutubeDL.execute(req)
                require(File(folder,"track").isFile)
                invoke.resolve(JSObject().put("ready", true))
            } catch (e: LinkageError) {
                // Class initialization failures on this worker bypass catch (Exception).
                Log.e("VideoPlugin", "Failed to initialize the YouTube downloader", e)
                folder.deleteRecursively()
                invoke.reject("YouTube 오디오 도구를 준비하지 못했습니다. 원본 파일로 시도해 주세요.")
            } catch (e: Exception) {
                folder.deleteRecursively()
                invoke.reject("공개된 YouTube 오디오를 읽을 수 없습니다. 원본 파일로 시도해 주세요.")
            }
        }.start()
    }
}
