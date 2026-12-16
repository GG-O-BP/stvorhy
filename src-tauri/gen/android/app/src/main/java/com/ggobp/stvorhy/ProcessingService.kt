package com.ggobp.stvorhy

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.LocaleManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.content.res.Configuration
import android.os.Build
import android.os.Handler
import android.os.LocaleList
import android.os.Looper
import android.os.PowerManager
import android.webkit.WebView
import androidx.activity.result.ActivityResult
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import app.tauri.PermissionState
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.util.Locale

@InvokeArg
class ProcessingArgs {
    lateinit var token: String
    var events: Channel? = null
    var language = ""
    var stage = ""
    var percent = -1
    var downloading = false
    var cancellable = true
    var result = ""
}

// The foreground service and Studio's WebView run in the same app process.
// Keep one job on the main looper. Notification state carries no audio, file
// names or student identities. Late updates must not affect a new job.
private class Job(var state: ProcessingArgs, var start: Invoke?, val studio: RustWebView, val exports: ExportStore) {
    val token = state.token
    val events = requireNotNull(state.events)
    var service: ProcessingService? = null
}

private var active: Job? = null
private const val CHANNEL = "audio_processing"
private const val PROGRESS = 7041
private const val RESULT = 7042
private const val CANCEL = "com.ggobp.stvorhy.CANCEL_PROCESSING"

private fun NotificationManager.canShowProgress() = areNotificationsEnabled() &&
    (Build.VERSION.SDK_INT < 26 || getNotificationChannel(CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE)

@TauriPlugin(permissions = [Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications")])
class ProcessingPlugin(private val host: Activity) : Plugin(host) {
    private var owner: String? = null
    private var studio: RustWebView? = null
    private val exports = ExportStore(host.applicationContext)

    override fun load(webView: WebView) {
        studio = webView as? RustWebView
    }

    @Command
    fun language(invoke: Invoke) {
        val requested = invoke.parseArgs(ProcessingArgs::class.java).language
        host.runOnUiThread {
            val response = JSObject()
            if (Build.VERSION.SDK_INT >= 33) {
                val manager = host.getSystemService(LocaleManager::class.java)
                if (requested in listOf("ko", "ja", "en", "auto")) {
                    val desired = if (requested == "auto") LocaleList.getEmptyLocaleList()
                        else LocaleList.forLanguageTags(requested)
                    if (manager.applicationLocales != desired) manager.applicationLocales = desired
                }
                response.put("preference", manager.applicationLocales.get(0)?.language ?: "auto")
                response.put("system", manager.systemLocales.toLanguageTags())
            } else if (Build.VERSION.SDK_INT >= 24) {
                response.put("system", host.resources.configuration.locales.toLanguageTags())
            }
            invoke.resolve(response)
        }
    }

    @Command
    fun begin(invoke: Invoke) {
        val state = invoke.parseArgs(ProcessingArgs::class.java)
        host.runOnUiThread {
            val view = studio
            if (host.isDestroyed || active != null || state.events == null || view == null) {
                invoke.reject("백그라운드 작업을 시작할 수 없습니다.")
                return@runOnUiThread
            }
            owner = state.token
            active = Job(state, invoke, view, exports)
            try {
                ContextCompat.startForegroundService(host,
                    Intent(host, ProcessingService::class.java).putExtra("token", state.token))
            } catch (error: RuntimeException) {
                active = null
                invoke.reject("백그라운드 실행이 제한되었습니다.", error)
            }
        }
    }

    @Command
    fun update(invoke: Invoke) {
        val state = invoke.parseArgs(ProcessingArgs::class.java)
        host.runOnUiThread {
            active?.takeIf { it.token == state.token }?.service?.update(state)
            invoke.resolve()
        }
    }

    @Command
    fun finish(invoke: Invoke) {
        val state = invoke.parseArgs(ProcessingArgs::class.java)
        host.runOnUiThread {
            active?.takeIf { it.token == state.token }?.service?.finish(state.result)
            invoke.resolve()
        }
    }

    @Command
    fun exportFile(invoke: Invoke) {
        val args = invoke.getArgs()
        if (args.getString("operation") != "save") {
            exports.command(args) { ok ->
                if (ok) invoke.resolve() else invoke.reject("파일을 저장하지 못했습니다.")
            }
            return
        }
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(args.getString("mime"))
            .putExtra(Intent.EXTRA_TITLE, args.getString("name"))
        host.runOnUiThread {
            try {
                startActivityForResult(invoke, intent, "onExportLocation")
            } catch (error: RuntimeException) {
                invoke.reject("파일을 저장하지 못했습니다.", error)
            }
        }
    }

    @ActivityCallback
    fun onExportLocation(invoke: Invoke, result: ActivityResult) {
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) {
            invoke.resolve(JSObject().put("saved", false))
            return
        }
        exports.copy(invoke.getArgs().getString("token"), uri) { ok ->
            if (ok) invoke.resolve(JSObject().put("saved", true))
            else invoke.reject("파일을 저장하지 못했습니다.")
        }
    }

    @Command
    fun notifications(invoke: Invoke) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", invoke, "afterPermission")
        } else afterPermission(invoke)
    }

    @PermissionCallback
    fun afterPermission(invoke: Invoke) {
        host.runOnUiThread {
            val enabled = host.getSystemService(NotificationManager::class.java).canShowProgress()
            if (enabled) active?.takeIf { it.token == owner }?.let { it.service?.update(it.state) }
            invoke.resolve(JSObject().put("enabled", enabled))
        }
    }

    override fun onResume(activity: AppCompatActivity) {
        activity.getSystemService(NotificationManager::class.java).cancel(RESULT)
    }

    override fun onDestroy(activity: AppCompatActivity) {
        studio = null
        active?.takeIf { it.token == owner }?.let { job ->
            job.service?.finish("") ?: run {
                active = null
                job.start?.reject("작업 화면이 종료되었습니다.")
            }
        }
        exports.close()
    }
}

class ProcessingService : Service() {
    private val manager by lazy { getSystemService(NotificationManager::class.java) }
    private val handler = Handler(Looper.getMainLooper())
    private var lock: PowerManager.WakeLock? = null
    private var foregroundType = -1
    private var workers: ProcessingHost? = null

    override fun onBind(intent: Intent?) = null

    // Use the UI preference even on Android versions without per-app locales.
    private fun strings(state: ProcessingArgs) = createConfigurationContext(
        Configuration(resources.configuration).apply {
            setLocale(Locale.forLanguageTag(state.language.ifEmpty { "ko" }))
        }
    )

    private fun notification() = NotificationCompat.Builder(this, CHANNEL)
        .setSmallIcon(R.drawable.ic_processing)
        .setContentIntent(PendingIntent.getActivity(this, 0,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
        .setOnlyAlertOnce(true)
        .setPriority(NotificationCompat.PRIORITY_LOW)
        .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val job = active
        if (job == null || intent?.getStringExtra("token") != job.token) {
            if (job == null) stopSelfResult(startId)
            return START_NOT_STICKY
        }
        if (intent.action == CANCEL) {
            if (job.state.cancellable) interrupt("cancel")
            return START_NOT_STICKY
        }
        job.service = this
        try {
            if (Build.VERSION.SDK_INT >= 26) {
                manager.createNotificationChannel(NotificationChannel(CHANNEL, strings(job.state).getString(R.string.processing_channel), NotificationManager.IMPORTANCE_LOW))
            }
            manager.cancel(RESULT)
            publish(job.state)
            // Keep the CPU available for user-requested processing with the screen off.
            // Never wake the display, take audio focus or start a microphone service.
            val limit = 6 * 60 * 60 * 1000L
            lock = getSystemService(PowerManager::class.java)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Stvorhy:Processing")
                .apply { acquire(limit) }
            handler.postDelayed({ interrupt("timeout") }, limit)
            val engine = ProcessingHost(this, job.exports, job.token) { message ->
                if (active !== job) return@ProcessingHost
                if (message.has("result")) {
                    // A hidden Activity may already be frozen. Commit and notify
                    // without waiting for the Studio page to handle its reply.
                    if (job.studio.windowVisibility != android.view.View.VISIBLE)
                        finish(message.getString("result"))
                } else {
                    update(ProcessingArgs().apply {
                        token = job.token
                        language = job.state.language
                        stage = message.getString("stage")
                        percent = message.getInt("percent")
                        cancellable = message.getBoolean("cancellable")
                    })
                }
            }
            workers = engine
            engine.connect(job.studio)
            job.start?.resolve(JSObject().put("enabled", manager.canShowProgress()).put("workers", true))
            job.start = null
        } catch (error: RuntimeException) {
            job.start?.reject("백그라운드 작업을 시작할 수 없습니다.", error)
            finish("")
        }
        return START_NOT_STICKY
    }

    @SuppressLint("MissingPermission")
    private fun publish(state: ProcessingArgs) {
        val text = strings(state)
        val builder = notification()
            .setContentTitle(text.getString(R.string.app_name) + " · " + text.getString(R.string.processing_progress))
            .setContentText(state.stage.take(100))
            .setOngoing(true)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setProgress(100, state.percent.coerceIn(0, 100), state.percent < 0)
        if (state.cancellable) {
            val cancel = Intent(this, ProcessingService::class.java)
                .setAction(CANCEL).putExtra("token", state.token)
            builder.addAction(0, text.getString(R.string.processing_cancel), PendingIntent.getService(this, state.token.hashCode(), cancel,
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
        }
        val note = builder.build()
        val type = when {
            Build.VERSION.SDK_INT >= 35 && !state.downloading -> ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROCESSING
            Build.VERSION.SDK_INT >= 29 -> ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            else -> 0
        }
        if (type != foregroundType) {
            if (Build.VERSION.SDK_INT >= 29) startForeground(PROGRESS, note, type)
            else startForeground(PROGRESS, note)
            foregroundType = type
        } else if (manager.canShowProgress()) manager.notify(PROGRESS, note)
    }

    fun update(state: ProcessingArgs) {
        val job = active?.takeIf { it.service === this && it.token == state.token } ?: return
        job.state = state
        try {
            publish(state)
        } catch (_: RuntimeException) {
            interrupt("unavailable")
        }
    }

    private fun interrupt(reason: String) {
        val job = active?.takeIf { it.service === this } ?: return
        try {
            job.exports.discard(job.token)
            job.events.send(JSObject().put("reason", reason))
        } finally {
            finish("")
        }
    }

    private fun release() {
        handler.removeCallbacksAndMessages(null)
        lock?.let { if (it.isHeld) it.release() }
        lock = null
        workers?.close()
        workers = null
        foregroundType = -1
    }

    @SuppressLint("MissingPermission")
    fun finish(result: String) {
        val job = active?.takeIf { it.service === this } ?: return
        val text = strings(job.state)
        active = null
        release()
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
        val title = when (result) {
            "done" -> text.getString(R.string.processing_done)
            "error" -> text.getString(R.string.processing_error)
            "save" -> text.getString(R.string.processing_save)
            else -> return
        }
        // Completion is already committed even if the permission is revoked mid-job.
        try {
            if (manager.canShowProgress()) {
                manager.notify(RESULT, notification().setContentTitle(title)
                    .setContentText(text.getString(R.string.processing_back)).setAutoCancel(true).build())
            }
        } catch (_: SecurityException) {
            // The result is also shown in the app.
        }
    }

    override fun onTimeout(startId: Int, fgsType: Int) {
        interrupt("timeout")
        stopSelfResult(startId)
    }

    override fun onDestroy() {
        if (active?.service === this) interrupt("unavailable")
        release()
        super.onDestroy()
    }
}
