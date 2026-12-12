package com.classicarcade.retrocade

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import androidx.activity.result.ActivityResult
import androidx.documentfile.provider.DocumentFile
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.security.MessageDigest

/**
 * Native Android storage bridge for CLASSIC ARCADE.
 *
 * Uses Android's Storage Access Framework (SAF) for user-selected ROM/BIOS imports
 * and exports, while persisting app-managed binaries inside app-private storage
 * (context.filesDir/classic_arcade) with native SHA-256 verification and duplicate detection.
 */
@CapacitorPlugin(name = "ClassicArcadeStorage")
class ClassicArcadeStoragePlugin : Plugin() {

    private var pendingBackupJson: String? = null

    private fun vaultRoot(): File {
        val dir = File(context.filesDir, "classic_arcade")
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    private fun categoryDir(category: String): File {
        val safeCategory = when (category.lowercase()) {
            "roms", "bios", "saves", "backups" -> category.lowercase()
            else -> "roms"
        }
        val dir = File(vaultRoot(), safeCategory)
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    private fun sanitizeFileName(raw: String?): String {
        val base = (raw ?: "file.bin")
            .replace(Regex("[/\\\\?%*:|\"<>]"), "_")
            .replace(Regex("\\.\\.+"), ".")
            .trim()
        return if (base.isEmpty()) "file.bin" else base.take(180)
    }

    private fun resolveSafePrivateFile(relativePath: String): File? {
        if (relativePath.isBlank() || relativePath.contains("..") || relativePath.startsWith("/")) {
            return null
        }
        val rootCanonical = vaultRoot().canonicalPath
        val target = File(vaultRoot(), relativePath)
        val targetCanonical = target.canonicalPath
        if (!targetCanonical.startsWith(rootCanonical + File.separator)) {
            return null
        }
        return target
    }

    private fun queryDisplayName(uri: Uri): String {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
            ?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) {
                        val name = cursor.getString(idx)
                        if (!name.isNullOrBlank()) return sanitizeFileName(name)
                    }
                }
            }
        return sanitizeFileName(uri.lastPathSegment?.substringAfterLast('/'))
    }

    private fun computeSha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        FileInputStream(file).use { fis ->
            val buf = ByteArray(16384)
            var read: Int
            while (fis.read(buf).also { read = it } != -1) {
                digest.update(buf, 0, read)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    private fun existingHashesInCategory(category: String): Map<String, File> {
        val dir = categoryDir(category)
        val map = mutableMapOf<String, File>()
        dir.listFiles()?.forEach { f ->
            if (f.isFile) {
                val hashPrefix = f.name.substringBefore("__", "")
                if (hashPrefix.length == 64) {
                    map[hashPrefix] = f
                }
            }
        }
        return map
    }

    @PluginMethod
    fun pickAndImportFiles(call: PluginCall) {
        val category = call.getString("category", "roms") ?: "roms"
        val allowMultiple = call.getBoolean("allowMultiple", true) ?: true

        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, allowMultiple)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }

        call.data.put("category", category)
        startActivityForResult(call, intent, "handleSafImportResult")
    }

    @ActivityCallback
    private fun handleSafImportResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        if (result.resultCode != Activity.RESULT_OK || result.data == null) {
            val cancelled = JSObject().apply {
                put("cancelled", true)
                put("imported", JSArray())
                put("duplicates", JSArray())
            }
            call.resolve(cancelled)
            return
        }

        val category = call.getString("category", "roms") ?: "roms"
        val uris = mutableListOf<Uri>()
        val data = result.data!!
        val clip = data.clipData
        if (clip != null) {
            for (i in 0 until clip.itemCount) {
                clip.getItemAt(i)?.uri?.let { uris.add(it) }
            }
        } else {
            data.data?.let { uris.add(it) }
        }

        val imported = JSArray()
        val duplicates = JSArray()
        val destDir = categoryDir(category)
        val existingByHash = existingHashesInCategory(category).toMutableMap()

        for (uri in uris) {
            val displayName = queryDisplayName(uri)
            val tempFile = File.createTempFile("ca_import_", ".tmp", context.cacheDir)
            try {
                context.contentResolver.openInputStream(uri)?.use { input ->
                    FileOutputStream(tempFile).use { output ->
                        input.copyTo(output, bufferSize = 16384)
                    }
                } ?: continue

                val sha256 = computeSha256(tempFile)
                val sizeBytes = tempFile.length()

                if (existingByHash.containsKey(sha256)) {
                    duplicates.put(JSObject().apply {
                        put("fileName", displayName)
                        put("sha256", sha256)
                        put("sizeBytes", sizeBytes)
                    })
                    continue
                }

                val storedFileName = "${sha256}__${displayName}"
                val finalFile = File(destDir, storedFileName)
                tempFile.copyTo(finalFile, overwrite = true)
                existingByHash[sha256] = finalFile

                val relativePath = "$category/$storedFileName"
                imported.put(JSObject().apply {
                    put("fileName", displayName)
                    put("relativePath", relativePath)
                    put("sha256", sha256)
                    put("sizeBytes", sizeBytes)
                })
            } catch (_: Exception) {
                // Skip unreadable document while preserving remaining selected files
            } finally {
                tempFile.delete()
            }
        }

        call.resolve(JSObject().apply {
            put("cancelled", false)
            put("imported", imported)
            put("duplicates", duplicates)
        })
    }

    private val supportedRomExtensions = setOf(
        ".nes", ".sfc", ".smc", ".fig", ".swc",
        ".md", ".gen", ".smd", ".gb", ".gbc", ".gba",
        ".cue", ".chd", ".iso", ".pbp", ".bin", ".zip", ".7z"
    )

    private fun isSupportedRomFileName(name: String): Boolean {
        val lower = name.lowercase()
        if (lower.startsWith(".") || lower.startsWith("._")) return false
        return supportedRomExtensions.any { lower.endsWith(it) }
    }

    private fun collectFolderDocuments(
        dir: DocumentFile,
        prefix: String,
        depth: Int,
        maxDepth: Int,
        maxFiles: Int,
        out: MutableList<Pair<DocumentFile, String>>,
        counters: IntArray
    ) {
        if (depth > maxDepth || out.size >= maxFiles) return
        val children = try {
            dir.listFiles()
        } catch (_: Exception) {
            emptyArray()
        }
        for (child in children) {
            if (out.size >= maxFiles) break
            val name = child.name ?: continue
            if (name.startsWith(".") || name == "__MACOSX") continue
            val rel = if (prefix.isEmpty()) name else "$prefix/$name"
            if (child.isDirectory) {
                collectFolderDocuments(child, rel, depth + 1, maxDepth, maxFiles, out, counters)
            } else if (child.isFile) {
                counters[0]++ // scanned total files
                if (isSupportedRomFileName(name)) {
                    out.add(Pair(child, rel))
                } else {
                    counters[1]++ // skipped non-ROM files
                }
            }
        }
    }

    @PluginMethod
    fun pickAndImportFolder(call: PluginCall) {
        val category = call.getString("category", "roms") ?: "roms"
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        call.data.put("category", category)
        startActivityForResult(call, intent, "handleSafFolderResult")
    }

    @ActivityCallback
    private fun handleSafFolderResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val treeUri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || treeUri == null) {
            call.resolve(JSObject().apply {
                put("cancelled", true)
                put("folderName", "")
                put("scannedCount", 0)
                put("skippedNonRomCount", 0)
                put("imported", JSArray())
                put("duplicates", JSArray())
            })
            return
        }

        val rootDoc = DocumentFile.fromTreeUri(context, treeUri)
        if (rootDoc == null || !rootDoc.exists()) {
            call.reject("Unable to access the selected Android folder.")
            return
        }

        val category = call.getString("category", "roms") ?: "roms"
        val folderName = sanitizeFileName(rootDoc.name ?: "Selected Folder")
        val candidates = mutableListOf<Pair<DocumentFile, String>>()
        val counters = intArrayOf(0, 0) // [0]=scanned, [1]=skippedNonRom
        collectFolderDocuments(
            dir = rootDoc,
            prefix = "",
            depth = 0,
            maxDepth = 5,
            maxFiles = 200,
            out = candidates,
            counters = counters
        )

        val imported = JSArray()
        val duplicates = JSArray()
        val destDir = categoryDir(category)
        val existingByHash = existingHashesInCategory(category).toMutableMap()
        val maxSingleBytes = 64L * 1024L * 1024L

        for ((doc, relPath) in candidates) {
            val displayName = sanitizeFileName(doc.name ?: "rom.bin")
            val docLen = doc.length()
            if (docLen > maxSingleBytes) continue

            val tempFile = File.createTempFile("ca_folder_", ".tmp", context.cacheDir)
            try {
                context.contentResolver.openInputStream(doc.uri)?.use { input ->
                    FileOutputStream(tempFile).use { output ->
                        val buf = ByteArray(16384)
                        var total = 0L
                        var read: Int
                        while (input.read(buf).also { read = it } != -1) {
                            total += read
                            if (total > maxSingleBytes) {
                                throw IllegalStateException("File exceeds 64 MB limit")
                            }
                            output.write(buf, 0, read)
                        }
                    }
                } ?: continue

                val sha256 = computeSha256(tempFile)
                val sizeBytes = tempFile.length()

                if (existingByHash.containsKey(sha256)) {
                    duplicates.put(JSObject().apply {
                        put("fileName", displayName)
                        put("sourcePath", "$folderName/$relPath")
                        put("sha256", sha256)
                        put("sizeBytes", sizeBytes)
                    })
                    continue
                }

                val storedFileName = "${sha256}__${displayName}"
                val finalFile = File(destDir, storedFileName)
                tempFile.copyTo(finalFile, overwrite = true)
                existingByHash[sha256] = finalFile

                imported.put(JSObject().apply {
                    put("fileName", displayName)
                    put("sourcePath", "$folderName/$relPath")
                    put("relativePath", "$category/$storedFileName")
                    put("sha256", sha256)
                    put("sizeBytes", sizeBytes)
                })
            } catch (_: Exception) {
                // Skip unreadable or oversized file while continuing folder scan
            } finally {
                tempFile.delete()
            }
        }

        call.resolve(JSObject().apply {
            put("cancelled", false)
            put("folderName", folderName)
            put("scannedCount", counters[0])
            put("skippedNonRomCount", counters[1])
            put("imported", imported)
            put("duplicates", duplicates)
        })
    }

    @PluginMethod
    fun writePrivateFile(call: PluginCall) {
        val category = call.getString("category", "roms") ?: "roms"
        val fileName = sanitizeFileName(call.getString("fileName"))
        val base64Data = call.getString("base64Data")
        if (base64Data.isNullOrEmpty()) {
            call.reject("Missing base64Data payload.")
            return
        }

        try {
            val bytes = Base64.decode(base64Data, Base64.DEFAULT)
            val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
            val sha256 = digest.joinToString("") { "%02x".format(it) }
            val destDir = categoryDir(category)
            val storedFileName = "${sha256}__${fileName}"
            val finalFile = File(destDir, storedFileName)
            if (!finalFile.exists()) {
                FileOutputStream(finalFile).use { it.write(bytes) }
            }
            call.resolve(JSObject().apply {
                put("fileName", fileName)
                put("relativePath", "$category/$storedFileName")
                put("sha256", sha256)
                put("sizeBytes", finalFile.length())
            })
        } catch (e: Exception) {
            call.reject("Failed to write private file: ${e.message}")
        }
    }

    @PluginMethod
    fun readPrivateFile(call: PluginCall) {
        val relativePath = call.getString("relativePath") ?: ""
        val target = resolveSafePrivateFile(relativePath)
        if (target == null || !target.exists() || !target.isFile) {
            call.reject("Private file not found.")
            return
        }
        try {
            val bytes = target.readBytes()
            val encoded = Base64.encodeToString(bytes, Base64.NO_WRAP)
            call.resolve(JSObject().apply {
                put("base64Data", encoded)
                put("sizeBytes", bytes.size)
            })
        } catch (e: Exception) {
            call.reject("Failed to read private file: ${e.message}")
        }
    }

    @PluginMethod
    fun deletePrivateFile(call: PluginCall) {
        val relativePath = call.getString("relativePath") ?: ""
        val target = resolveSafePrivateFile(relativePath)
        if (target == null) {
            call.reject("Invalid private file path.")
            return
        }
        val deleted = if (target.exists()) target.delete() else false
        call.resolve(JSObject().apply { put("deleted", deleted) })
    }

    @PluginMethod
    fun getStorageSummary(call: PluginCall) {
        var totalBytes = 0L
        var romCount = 0
        var biosCount = 0
        var saveCount = 0

        categoryDir("roms").listFiles()?.forEach {
            if (it.isFile) {
                romCount++
                totalBytes += it.length()
            }
        }
        categoryDir("bios").listFiles()?.forEach {
            if (it.isFile) {
                biosCount++
                totalBytes += it.length()
            }
        }
        categoryDir("saves").listFiles()?.forEach {
            if (it.isFile) {
                saveCount++
                totalBytes += it.length()
            }
        }

        call.resolve(JSObject().apply {
            put("rootPath", vaultRoot().absolutePath)
            put("totalBytes", totalBytes)
            put("romCount", romCount)
            put("biosCount", biosCount)
            put("saveCount", saveCount)
        })
    }

    @PluginMethod
    fun exportBackupJson(call: PluginCall) {
        val jsonContent = call.getString("jsonContent")
        val suggestedName = sanitizeFileName(call.getString("fileName") ?: "classic-arcade-backup.json")
        if (jsonContent.isNullOrEmpty()) {
            call.reject("Backup JSON content is empty.")
            return
        }
        pendingBackupJson = jsonContent

        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "application/json"
            putExtra(Intent.EXTRA_TITLE, suggestedName)
        }
        startActivityForResult(call, intent, "handleExportBackupResult")
    }

    @ActivityCallback
    private fun handleExportBackupResult(call: PluginCall?, result: ActivityResult) {
        val payload = pendingBackupJson
        pendingBackupJson = null
        if (call == null) return

        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null || payload == null) {
            call.resolve(JSObject().apply { put("exported", false) })
            return
        }

        try {
            context.contentResolver.openOutputStream(uri)?.use { out ->
                out.write(payload.toByteArray(Charsets.UTF_8))
            }
            call.resolve(JSObject().apply {
                put("exported", true)
                put("uri", uri.toString())
            })
        } catch (e: Exception) {
            call.reject("Unable to write backup file: ${e.message}")
        }
    }
}
