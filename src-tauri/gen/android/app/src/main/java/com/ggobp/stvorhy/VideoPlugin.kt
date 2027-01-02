// SPDX-License-Identifier: MPL-2.0
// For GPLv3 builds see public/NOTICE.txt and MPL 2.0 section 3.3.
package com.ggobp.stvorhy

import android.app.Activity
import android.util.Log
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.annotation.InvokeArg
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import java.io.File
import java.util.concurrent.ConcurrentHashMap

@InvokeArg
class VideoArgs {
    lateinit var id: String
    lateinit var token: String
    var progress: Channel? = null
    var videoOnly: Boolean = false
}

@TauriPlugin
class VideoPlugin(private val activity: Activity) : Plugin(activity) {
    private val active = ConcurrentHashMap.newKeySet<String>()
    private var initialized = false

    // Both tracks can start together. Never overwrite the zipapp while a
    // second Python process is using it, including on the first app launch.
    @Synchronized
    private fun prepare() {
        if (initialized) return
        val target = File(activity.noBackupFilesDir, "youtubedl-android/yt-dlp/yt-dlp")
        target.parentFile!!.mkdirs()
        activity.assets.open("yt-dlp").use { input ->
            target.outputStream().use { input.copyTo(it) }
        }
        YoutubeDL.init(activity)
        initialized = true
    }

    @Command
    fun cancel(invoke: Invoke) {
        val token = invoke.parseArgs(VideoArgs::class.java).token
        if (active.remove(token)) Thread { YoutubeDL.destroyProcessById(token) }.start()
        invoke.resolve()
    }

    @Command
    fun audio(invoke: Invoke) {
        val args = invoke.parseArgs(VideoArgs::class.java)
        val id = args.id
        val token = args.token
        if (!id.matches(Regex("[-_a-zA-Z0-9]{11}"))) return invoke.reject("Invalid video ID")
        if (!active.add(token)) return invoke.reject("이미 불러오는 중입니다.")
        fun update(stage: String, percent: Int = 0) {
            args.progress?.send(JSObject().put("stage", stage).put("percent", percent))
        }
        Thread {
            val folder = File(activity.cacheDir, "yt-$token")
            try {
                update("다운로드 준비 중")
                prepare()
                check(token in active)
                folder.mkdirs()
                val track = File(folder, "track")
                val req = YoutubeDLRequest("https://www.youtube.com/watch?v=$id")
                req.addOption("--ignore-config")
                req.addOption("--no-playlist")
                req.addOption("--newline")
                req.addOption("--socket-timeout", "10")
                req.addOption("--retries", "2")
                req.addOption("--extractor-retries", "1")
                req.addOption("--max-filesize", "90M")
                val format = if (args.videoOnly) "bestvideo[ext=mp4][vcodec^=avc1][height<=480]"
                    else "bestaudio[ext=webm]/bestaudio/best"
                req.addOption("-f", format)
                req.addOption("-o", track.path)
                // Keep the title with this download, separate from progress and the other track.
                req.addCommands(listOf("--print-to-file", "%(title)s", File(folder, "title").path))
                update("영상 확인 중")
                var previous = -1
                YoutubeDL.execute(req, token) { percent, _, line ->
                    if (line.startsWith("[download]") && token in active) {
                        val value = percent.toInt().coerceIn(0, 100)
                        if (value != previous) update("다운로드 중", value)
                        previous = value
                    }
                }
                check(token in active)
                require(track.length() in 1L..90L * 1024 * 1024)
                update("오디오 읽는 중", 100)
                invoke.resolve(JSObject().put("ready", true))
            } catch (e: LinkageError) {
                // Class initialization failures on this worker bypass catch (Exception).
                Log.e("VideoPlugin", "Failed to initialize the YouTube downloader", e)
                folder.deleteRecursively()
                invoke.reject("YouTube 오디오 도구를 준비하지 못했습니다. 원본 파일로 시도해 주세요.")
            } catch (e: Exception) {
                folder.deleteRecursively()
                invoke.reject("YouTube 오디오를 읽을 수 없습니다. 연결과 영상 공개 여부를 확인하거나 파일로 시도해 주세요.")
            } finally {
                active.remove(token)
            }
        }.start()
    }
}
