package com.ggobp.stvorhy

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import android.util.Base64
import java.io.File
import java.io.RandomAccessFile
import java.util.concurrent.Executors
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import org.json.JSONObject

// All file operations, including the final copy into the user-selected
// document, are serialized off the main thread. No caller supplies a path.
internal class ExportStore(private val context: Context) {
    private val io = Executors.newSingleThreadExecutor()
    private val root = File(context.cacheDir, "exports")
    private var current: Session? = null

    private class Session(val token: String, val folder: File) {
        val entries = linkedMapOf<String, File>()
        var output: File? = null
        val part get() = File(folder, entries.size.toString())
        var writer: RandomAccessFile? = null

        fun close() {
            try {
                writer?.close()
            } finally {
                folder.deleteRecursively()
            }
        }

        fun accept(args: JSONObject) {
            check(output == null)
            when (args.getString("operation")) {
                "write" -> {
                    val encoded = args.getString("data")
                    require(encoded.length in 1..262144)
                    val bytes = Base64.decode(encoded, Base64.NO_WRAP)
                    val pos = args.getLong("position")
                    val file = writer ?: RandomAccessFile(part, "rw").also { writer = it }
                    // A seekable WebM revisits its duration, segment size and index.
                    require(pos in 0..file.length())
                    file.seek(pos)
                    file.write(bytes)
                }
                "reset" -> writer?.setLength(0)
                "seal" -> {
                    val file = checkNotNull(writer)
                    val name = args.getString("name")
                    require(name.isNotBlank() && name !in listOf(".", "..") &&
                        '/' !in name && '\\' !in name && name !in entries)
                    check(file.length() > 0 && file.length() == args.getLong("size"))
                    file.fd.sync()
                    file.close()
                    writer = null
                    entries[name] = part
                }
                "prepare" -> {
                    check(writer == null && entries.isNotEmpty())
                    output = entries.values.singleOrNull() ?: archive()
                }
                else -> error("Unknown export operation")
            }
        }

        private fun archive(): File {
            val zip = File(folder, "archive")
            ZipOutputStream(zip.outputStream().buffered(131072)).use { out ->
                out.setLevel(0)
                for ((name, file) in entries) {
                    out.putNextEntry(ZipEntry(name))
                    file.inputStream().use { check(it.copyTo(out, 131072) == file.length()) }
                    out.closeEntry()
                    file.delete()
                }
            }
            return zip
        }
    }

    // A permission or document picker result may arrive during recreation.
    // Keep the last discard behind all accepted work and reject late replies.
    @Synchronized
    private fun submit(reply: (Boolean) -> Unit, work: Runnable) {
        if (io.isShutdown) reply(false) else io.execute(work)
    }

    fun command(args: JSONObject, reply: (Boolean) -> Unit) = submit(reply) {
        val result = runCatching {
            val token = args.getString("token")
            when (args.getString("operation")) {
                "begin" -> {
                    check(current == null)
                    // Remove incomplete private exports left by process death.
                    root.deleteRecursively()
                    check(root.mkdirs())
                    current = Session(token, root)
                }
                "discard" -> if (current?.token == token) discard()
                else -> session(token).accept(args)
            }
        }
        reply(result.isSuccess)
    }

    private fun session(token: String) = checkNotNull(current?.takeIf { it.token == token })

    fun copy(token: String, uri: Uri, reply: (Boolean) -> Unit) = submit(reply) {
        val resolver = context.contentResolver
        val result = runCatching {
            val file = checkNotNull(session(token).output)
            require(uri.scheme == "content")
            val expected = file.length()
            check(expected > 0)
            val descriptor = checkNotNull(resolver.openFileDescriptor(uri, "wt"))
            android.os.ParcelFileDescriptor.AutoCloseOutputStream(descriptor).use { out ->
                file.inputStream().use { check(it.copyTo(out, 131072) == expected) }
                out.flush()
                // Some providers use a pipe, which has no length or fsync.
                if (descriptor.statSize >= 0) {
                    out.fd.sync()
                    check(descriptor.statSize == expected)
                }
            }
        }
        if (result.isFailure) {
            // This URI only comes from ACTION_CREATE_DOCUMENT for this export.
            runCatching { DocumentsContract.deleteDocument(resolver, uri) }
        }
        reply(result.isSuccess)
    }

    // Cancellation can arrive while the Activity event queue is frozen.
    fun discard(token: String) = submit({}) {
        if (current?.token == token) runCatching { discard() }
    }

    private fun discard() {
        val old = current
        current = null
        old?.close()
    }

    @Synchronized
    fun close() {
        if (io.isShutdown) return
        io.execute { discard() }
        io.shutdown()
    }
}
