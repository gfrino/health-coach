package expo.modules.imagepaste

import android.content.ClipData
import android.content.Context
import android.net.Uri
import android.view.View
import androidx.core.view.ContentInfoCompat
import androidx.core.view.OnReceiveContentListener
import androidx.core.view.ViewCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.UUID

/**
 * Incolla le foto copiate nel campo della chat: "Incolla" del menu (tieni premuto sul campo), e
 * anche le immagini inserite dalla tastiera (es. Gboard), arrivano come allegato invece che come
 * testo `content://…`. Il listener si attacca al campo che ha il focus quando JS chiama
 * `setEnabled(true)` e si stacca con `setEnabled(false)`.
 */
class ImagePasteModule : Module() {
  private var target: View? = null

  private val listener = OnReceiveContentListener { view, payload ->
    val split = payload.partition { item -> isImage(view.context, item.uri) }
    val images = split.first
    val rest = split.second
    if (images != null) {
      val files = mutableListOf<Map<String, String>>()
      val clip: ClipData = images.clip
      for (i in 0 until minOf(clip.itemCount, 5)) {
        copyToCache(view.context, clip.getItemAt(i).uri)?.let { files.add(it) }
      }
      if (files.isNotEmpty()) sendEvent("onPasteImage", mapOf("files" to files))
    }
    rest
  }

  override fun definition() = ModuleDefinition {
    Name("ImagePaste")

    Events("onPasteImage")

    Function("setEnabled") { on: Boolean ->
      val activity = appContext.currentActivity ?: return@Function
      activity.runOnUiThread {
        detach()
        if (on) {
          val view = activity.currentFocus ?: return@runOnUiThread
          ViewCompat.setOnReceiveContentListener(view, arrayOf("image/*"), listener)
          target = view
        }
      }
    }

    OnDestroy {
      appContext.currentActivity?.runOnUiThread { detach() }
    }
  }

  private fun detach() {
    target?.let { ViewCompat.setOnReceiveContentListener(it, null, null) }
    target = null
  }

  private fun isImage(context: Context, uri: Uri?): Boolean =
    uri != null && context.contentResolver.getType(uri)?.startsWith("image/") == true

  /** Copia l'immagine (permesso temporaneo sull'URI) in un file dell'app. */
  private fun copyToCache(context: Context, uri: Uri?): Map<String, String>? {
    if (uri == null) return null
    return try {
      val mime = context.contentResolver.getType(uri) ?: "image/jpeg"
      val ext = when (mime) {
        "image/png" -> "png"
        "image/webp" -> "webp"
        "image/heic", "image/heif" -> "heic"
        else -> "jpg"
      }
      val file = File(context.cacheDir, "incollata-${UUID.randomUUID()}.$ext")
      context.contentResolver.openInputStream(uri)?.use { input ->
        file.outputStream().use { input.copyTo(it) }
      } ?: return null
      mapOf("uri" to Uri.fromFile(file).toString(), "mimeType" to mime)
    } catch (e: Exception) {
      null
    }
  }
}
