package com.ggobp.stvorhy

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import app.tauri.PermissionState
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@InvokeArg
class ProcessingArgs {
    lateinit var token: String
    var events: Channel? = null
    var stage = ""
    var percent = -1
    var downloading = false
    var cancellable = true
    var result = ""
}

// The foreground service and Studio's WebView run in the same app process.
// Keep just one job on the Android main looper. No audio, filenames, URLs or
// student identities cross this bridge. Late updates must not affect a new job.
private class Job(var state: ProcessingArgs, var start: Invoke?) {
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

    @Command
    fun begin(invoke: Invoke) {
        val state = invoke.parseArgs(ProcessingArgs::class.java)
        host.runOnUiThread {
            if (host.isDestroyed || active != null || state.events == null) {
                invoke.reject("백그라운드 작업을 시작할 수 없습니다.")
                return@runOnUiThread
            }
            owner = state.token
            active = Job(state, invoke)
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
        active?.takeIf { it.token == owner }?.let { job ->
            job.service?.finish("") ?: run {
                active = null
                job.start?.reject("작업 화면이 종료되었습니다.")
            }
        }
    }
}

class ProcessingService : Service() {
    private val manager by lazy { getSystemService(NotificationManager::class.java) }
    private val handler = Handler(Looper.getMainLooper())
    private var lock: PowerManager.WakeLock? = null
    private var foregroundType = -1

    override fun onBind(intent: Intent?) = null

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
                manager.createNotificationChannel(NotificationChannel(CHANNEL, "오디오 작업", NotificationManager.IMPORTANCE_LOW))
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
            job.start?.resolve(JSObject().put("enabled", manager.canShowProgress()))
            job.start = null
        } catch (error: RuntimeException) {
            job.start?.reject("백그라운드 작업을 시작할 수 없습니다.", error)
            finish("")
        }
        return START_NOT_STICKY
    }

    @SuppressLint("MissingPermission")
    private fun publish(state: ProcessingArgs) {
        val builder = notification()
            .setContentTitle(getString(R.string.app_name) + " · 오디오 처리 중")
            .setContentText(state.stage.take(100))
            .setOngoing(true)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setProgress(100, state.percent.coerceIn(0, 100), state.percent < 0)
        if (state.cancellable) {
            val cancel = Intent(this, ProcessingService::class.java)
                .setAction(CANCEL).putExtra("token", state.token)
            builder.addAction(0, "취소", PendingIntent.getService(this, state.token.hashCode(), cancel,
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
            job.events.send(JSObject().put("reason", reason))
        } finally {
            finish("")
        }
    }

    private fun release() {
        handler.removeCallbacksAndMessages(null)
        lock?.let { if (it.isHeld) it.release() }
        lock = null
        foregroundType = -1
    }

    @SuppressLint("MissingPermission")
    fun finish(result: String) {
        if (active?.service !== this) return
        active = null
        release()
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
        val title = when (result) {
            "done" -> "오디오 작업을 마쳤습니다."
            "error" -> "오디오 작업을 확인하세요."
            "save" -> "앱에서 저장 위치를 선택하세요."
            else -> return
        }
        // Completion is already committed even if the permission is revoked mid-job.
        try {
            if (manager.canShowProgress()) {
                manager.notify(RESULT, notification().setContentTitle(title)
                    .setContentText("눌러서 앱으로 돌아가기").setAutoCancel(true).build())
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
