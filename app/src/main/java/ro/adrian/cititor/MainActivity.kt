package ro.adrian.cititor

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.provider.OpenableColumns
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.util.Base64
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.fragment.app.FragmentActivity
import androidx.webkit.WebViewAssetLoader
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.security.KeyStore
import java.util.Locale
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlin.concurrent.thread

/**
 * Aplicația e un WebView care încarcă interfața din assets/www.
 * Partea nativă face doar ce nu poate face pagina web:
 * luminozitate, ecran complet, butoane volum, salvare fișiere, „Deschide cu…”.
 */
class MainActivity : FragmentActivity() {

    private companion object {
        const val REQ_PICK = 1
        const val REQ_SAVE = 2
        const val REQ_SCAN = 3
        const val START_URL = "https://appassets.androidplatform.net/assets/www/index.html"
        const val MAX_FILE = 40 * 1024 * 1024
    }

    private lateinit var web: WebView
    private var fileCb: ValueCallback<Array<Uri>>? = null
    private var pendingSaveB64: String? = null
    private var pendingExternal: String? = null      // fișier primit prin „Deschide cu…”
    @Volatile private var volumeKeys = false
    private var fullscreen = false
    private var loaded = false

    // Scanare cărți
    private var scanKeepImages = false
    @Volatile private var pendingScan: String? = null

    // Citire cu voce (motorul TTS al telefonului)
    private var tts: TextToSpeech? = null
    @Volatile private var ttsReady = false
    private var ttsRate = 1.0f

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        web = WebView(this).apply { setBackgroundColor(Color.parseColor("#F6F3EE")) }
        setContentView(web)

        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            textZoom = 100                 // mărimea textului o controlăm noi din aplicație
            setSupportZoom(false)
            builtInZoomControls = false
        }

        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, req: WebResourceRequest): WebResourceResponse? =
                loader.shouldInterceptRequest(req.url)

            // nicio navigare în afara aplicației
            override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest): Boolean =
                req.url.host != "appassets.androidplatform.net"

            override fun onPageFinished(view: WebView, url: String) {
                loaded = true
            }
        }

        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean {
                fileCb?.onReceiveValue(null)
                fileCb = cb
                val i = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                    if (p.mode == FileChooserParams.MODE_OPEN_MULTIPLE) putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                }
                return try {
                    startActivityForResult(Intent.createChooser(i, "Alege fișierul"), REQ_PICK)
                    true
                } catch (e: Exception) {
                    fileCb = null
                    toast("Nu există aplicație de fișiere pe acest dispozitiv")
                    false
                }
            }
        }

        web.addJavascriptInterface(Bridge(), "Android")
        web.loadUrl(START_URL)
        initTts()
        handleIntent(intent)
    }

    // ---------- Puntea JavaScript ↔ Android ----------
    private inner class Bridge {
        @JavascriptInterface
        fun setBrightness(v: Float) = runOnUiThread {
            window.attributes = window.attributes.apply {
                screenBrightness = if (v < 0) WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE else v.coerceIn(0.01f, 1f)
            }
        }

        @JavascriptInterface
        fun setKeepScreenOn(on: Boolean) = runOnUiThread {
            if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }

        @JavascriptInterface
        fun setFullscreen(on: Boolean) = runOnUiThread { fullscreen = on; applyFullscreen() }

        @JavascriptInterface
        fun setVolumeKeys(on: Boolean) { volumeKeys = on }

        @JavascriptInterface
        fun getBattery(): Int =
            (getSystemService(BATTERY_SERVICE) as? BatteryManager)
                ?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1

        @JavascriptInterface
        fun saveFile(name: String, mime: String, b64: String) {
            pendingSaveB64 = b64
            runOnUiThread {
                val i = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = mime
                    putExtra(Intent.EXTRA_TITLE, name)
                }
                try {
                    startActivityForResult(i, REQ_SAVE)
                } catch (e: Exception) {
                    pendingSaveB64 = null
                    js("app.onSaved(false)")
                }
            }
        }

        @JavascriptInterface
        fun getPendingFile(): String = synchronized(this@MainActivity) {
            val p = pendingExternal
            pendingExternal = null
            p ?: ""
        }

        @JavascriptInterface
        fun toast(msg: String) = runOnUiThread { this@MainActivity.toast(msg) }

        @JavascriptInterface
        fun exitApp() = runOnUiThread { finish() }

        /** Partajează un fișier (pachet .olib) prin meniul Android: WhatsApp, Telegram, Bluetooth, email… */
        @JavascriptInterface
        fun shareFile(name: String, mime: String, b64: String, text: String) {
            thread {
                try {
                    val dir = File(cacheDir, "share").apply { mkdirs(); listFiles()?.forEach { it.delete() } }
                    val f = File(dir, name.replace(Regex("[\\\\/:*?\"<>|]"), "_"))
                    f.writeBytes(Base64.decode(b64, Base64.DEFAULT))
                    val uri = FileProvider.getUriForFile(this@MainActivity, "$packageName.files", f)
                    runOnUiThread {
                        val i = Intent(Intent.ACTION_SEND).apply {
                            type = mime
                            putExtra(Intent.EXTRA_STREAM, uri)
                            putExtra(Intent.EXTRA_TEXT, text)
                            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        }
                        startActivity(Intent.createChooser(i, "Trimite prin…"))
                    }
                } catch (e: Exception) {
                    runOnUiThread { toast("Nu am putut partaja: ${e.message}", long = true) }
                }
            }
        }

        // ---------- Scanare pagini → text (ML Kit, pe telefon) ----------
        @JavascriptInterface
        fun scanPages(keepImages: Boolean) {
            scanKeepImages = keepImages
            runOnUiThread {
                val opts = GmsDocumentScannerOptions.Builder()
                    .setGalleryImportAllowed(true)
                    .setPageLimit(60)
                    .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG)
                    .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
                    .build()
                GmsDocumentScanning.getClient(opts).getStartScanIntent(this@MainActivity)
                    .addOnSuccessListener { sender ->
                        try { startIntentSenderForResult(sender, REQ_SCAN, null, 0, 0, 0) }
                        catch (e: Exception) { scanFail(e.message ?: "nu pot porni scanerul") }
                    }
                    .addOnFailureListener { scanFail("Scanerul are nevoie de Google Play Services actualizat (" + (it.message ?: "") + ")") }
            }
        }

        @JavascriptInterface
        fun getScanResult(): String { val r = pendingScan; pendingScan = null; return r ?: "" }

        // ---------- Deblocare cu amprentă / față / codul telefonului ----------
        /** "ok:1" = se poate folosi și e activată; "no:0" = telefonul nu are blocare de ecran etc. */
        @JavascriptInterface
        fun bioStatus(): String {
            val can = BiometricManager.from(this@MainActivity).canAuthenticate(authenticators()) == BiometricManager.BIOMETRIC_SUCCESS
            return (if (can) "ok" else "no") + ":" + (if (bioPrefs.contains("ct")) "1" else "0")
        }

        /** Păstrează secretul (cheia contului) criptat cu o cheie din seiful Android, deblocabilă doar de proprietarul telefonului. */
        @JavascriptInterface
        fun bioEnroll(secretB64: String) {
            authenticate("Activează deblocarea StUdyON", {
                try {
                    val c = Cipher.getInstance("AES/GCM/NoPadding")
                    c.init(Cipher.ENCRYPT_MODE, bioKey(true))
                    val ct = c.doFinal(Base64.decode(secretB64, Base64.NO_WRAP))
                    bioPrefs.edit()
                        .putString("iv", Base64.encodeToString(c.iv, Base64.NO_WRAP))
                        .putString("ct", Base64.encodeToString(ct, Base64.NO_WRAP)).apply()
                    bioResult("enroll", true, "")
                } catch (e: Exception) { bioResult("enroll", false, e.message ?: "eroare") }
            }, { bioResult("enroll", false, it) })
        }

        @JavascriptInterface
        fun bioUnlock() {
            if (!bioPrefs.contains("ct")) { bioResult("unlock", false, "neactivat"); return }
            authenticate("Deblochează StUdyON", {
                try {
                    val key = bioKey(false) ?: throw Exception("cheia de deblocare lipsește")
                    val c = Cipher.getInstance("AES/GCM/NoPadding")
                    c.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, Base64.decode(bioPrefs.getString("iv", ""), Base64.NO_WRAP)))
                    val pt = c.doFinal(Base64.decode(bioPrefs.getString("ct", ""), Base64.NO_WRAP))
                    bioResult("unlock", true, Base64.encodeToString(pt, Base64.NO_WRAP))
                } catch (e: KeyPermanentlyInvalidatedException) {
                    disableBio(); bioResult("unlock", false, "invalidat")
                } catch (e: Exception) { bioResult("unlock", false, e.message ?: "eroare") }
            }, { bioResult("unlock", false, it) })
        }

        @JavascriptInterface
        fun bioDisable() { disableBio() }

        @JavascriptInterface
        @Suppress("DEPRECATION")
        fun setBars(color: String, light: Boolean) = runOnUiThread {
            try {
                val c = Color.parseColor(color)
                window.statusBarColor = c
                window.navigationBarColor = c
                barsLight = light
                if (!fullscreen) window.decorView.systemUiVisibility = barFlags()
            } catch (_: Exception) { }
        }

        @JavascriptInterface
        fun appVersion(): String = try { packageManager.getPackageInfo(packageName, 0).versionName ?: "" } catch (e: Exception) { "" }

        @JavascriptInterface
        fun ttsAvailable(): Boolean = ttsReady

        /** Pune textul în coada de citire. flush=true golește coada (pornire de la zero). */
        @JavascriptInterface
        fun ttsSpeak(text: String, id: String, flush: Boolean): Boolean {
            val t = tts ?: return false
            if (!ttsReady) return false
            t.setSpeechRate(ttsRate)
            val r = t.speak(text, if (flush) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD, null, id)
            return r == TextToSpeech.SUCCESS
        }

        @JavascriptInterface
        fun ttsStop() { tts?.stop() }

        /** Vocile instalate pentru română și engleză: [{name, lang, q, net}] */
        @JavascriptInterface
        fun ttsVoices(): String {
            val t = tts ?: return "[]"
            if (!ttsReady) return "[]"
            val arr = JSONArray()
            try {
                for (v in t.voices ?: emptySet()) {
                    val lang = v.locale.language
                    if (lang != "ro" && lang != "en") continue
                    if (v.features?.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) == true) continue
                    arr.put(JSONObject().put("name", v.name).put("lang", v.locale.toLanguageTag())
                        .put("q", v.quality).put("net", v.isNetworkConnectionRequired))
                }
            } catch (_: Exception) { }
            return arr.toString()
        }

        /** Alege vocea după nume; dacă lipsește, doar limba (ex. „en-US”). */
        @JavascriptInterface
        fun ttsSetVoice(name: String, lang: String): Boolean {
            val t = tts ?: return false
            return try {
                val v = if (name.isNotEmpty()) t.voices?.firstOrNull { it.name == name } else null
                if (v != null) t.voice = v else t.language = Locale.forLanguageTag(lang)
                true
            } catch (e: Exception) { false }
        }

        /** Probă de voce (nu afectează citirea cărții). */
        @JavascriptInterface
        fun ttsPreview(text: String) {
            tts?.setSpeechRate(ttsRate)
            tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "preview")
        }

        @JavascriptInterface
        fun openTtsSettings() = runOnUiThread {
            try { startActivity(Intent("com.android.settings.TTS_SETTINGS").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            catch (_: Exception) { toast("Deschide Setări → Accesibilitate → Transformare text în vorbire", long = true) }
        }

        @JavascriptInterface
        fun ttsSetRate(r: Float) { ttsRate = r.coerceIn(0.4f, 2.5f); tts?.setSpeechRate(ttsRate) }
    }

    private fun toast(msg: String, long: Boolean = false) =
        Toast.makeText(this, msg, if (long) Toast.LENGTH_LONG else Toast.LENGTH_SHORT).show()

    private fun js(code: String) = runOnUiThread { web.evaluateJavascript("window.app&&$code", null) }

    @Suppress("DEPRECATION")
    private fun applyFullscreen() {
        window.decorView.systemUiVisibility = if (fullscreen) {
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or View.SYSTEM_UI_FLAG_FULLSCREEN or
                View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        } else barFlags()
    }

    // culoarea barelor de sistem urmează tema aplicației (icoane închise pe fundal deschis)
    private var barsLight = true
    @Suppress("DEPRECATION")
    private fun barFlags(): Int {
        var f = View.SYSTEM_UI_FLAG_VISIBLE
        if (barsLight) {
            f = f or View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
        }
        return f
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus && fullscreen) applyFullscreen()
    }

    // ---------- Fișiere primite din alte aplicații ----------
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIntent(intent)
    }

    @Suppress("DEPRECATION")
    private fun handleIntent(it: Intent?) {
        if (it == null) return
        var uri: Uri? = null
        var text: String? = null
        when (it.action) {
            Intent.ACTION_VIEW -> uri = it.data
            Intent.ACTION_SEND -> {
                uri = it.getParcelableExtra(Intent.EXTRA_STREAM)
                if (uri == null) text = it.getStringExtra(Intent.EXTRA_TEXT)
            }
        }
        if (uri == null && text == null) return
        thread {
            try {
                val o = JSONObject()
                if (uri != null) {
                    o.put("name", nameOf(uri))
                    o.put("b64", Base64.encodeToString(readAll(uri), Base64.NO_WRAP))
                } else {
                    o.put("name", "Text partajat")
                    o.put("text", text)
                }
                synchronized(this) { pendingExternal = o.toString() }
                runOnUiThread { if (loaded) web.evaluateJavascript("window.app&&app.checkPending()", null) }
            } catch (e: Exception) {
                runOnUiThread { toast("Nu am putut citi fișierul: ${e.message}", long = true) }
            }
        }
    }

    private fun nameOf(u: Uri): String {
        try {
            contentResolver.query(u, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) c.getString(0)?.let { return it }
            }
        } catch (_: Exception) { }
        return u.lastPathSegment ?: "carte.txt"
    }

    private fun readAll(u: Uri): ByteArray {
        val input = contentResolver.openInputStream(u) ?: throw Exception("flux gol")
        input.use { inp ->
            val bo = ByteArrayOutputStream()
            val buf = ByteArray(65536)
            var total = 0
            while (true) {
                val n = inp.read(buf)
                if (n <= 0) break
                total += n
                if (total > MAX_FILE) throw Exception("fișier prea mare (max 40 MB)")
                bo.write(buf, 0, n)
            }
            return bo.toByteArray()
        }
    }

    @Deprecated("Folosit pentru alegerea și salvarea fișierelor")
    override fun onActivityResult(req: Int, res: Int, data: Intent?) {
        super.onActivityResult(req, res, data)
        when (req) {
            REQ_PICK -> {
                var out: Array<Uri>? = null
                if (res == RESULT_OK && data != null) {
                    val clip = data.clipData
                    out = when {
                        clip != null -> Array(clip.itemCount) { clip.getItemAt(it).uri }
                        data.data != null -> arrayOf(data.data!!)
                        else -> null
                    }
                }
                fileCb?.onReceiveValue(out)
                fileCb = null
            }
            REQ_SCAN -> {
                if (res == RESULT_OK) handleScan(data) else scanFail("anulat")
            }
            REQ_SAVE -> {
                val b64 = pendingSaveB64
                pendingSaveB64 = null
                val uri = data?.data
                if (res != RESULT_OK || uri == null || b64 == null) {
                    js("app.onSaved(false)")
                    return
                }
                thread {
                    val ok = try {
                        contentResolver.openOutputStream(uri, "wt")?.use { it.write(Base64.decode(b64, Base64.DEFAULT)) }
                            ?: throw Exception("nu pot scrie")
                        true
                    } catch (e: Exception) {
                        false
                    }
                    js("app.onSaved($ok)")
                }
            }
        }
    }

    // ---------- Taste: volum = întoarce pagina, Înapoi = gestionat de pagină ----------
    override fun dispatchKeyEvent(e: KeyEvent): Boolean {
        val k = e.keyCode
        if (volumeKeys && (k == KeyEvent.KEYCODE_VOLUME_DOWN || k == KeyEvent.KEYCODE_VOLUME_UP)) {
            if (e.action == KeyEvent.ACTION_DOWN) {
                val dir = if (k == KeyEvent.KEYCODE_VOLUME_DOWN) 1 else -1
                web.evaluateJavascript("window.app&&app.volumeKey($dir)", null)
            }
            return true
        }
        return super.dispatchKeyEvent(e)
    }

    @Deprecated("Gestionăm Înapoi din pagina web")
    override fun onBackPressed() {
        web.evaluateJavascript("(window.app&&app.back())?1:0") { v -> if (v != "1") realBack() }
    }

    @Suppress("DEPRECATION")
    private fun realBack() = super.onBackPressed()

    override fun onPause() {
        web.evaluateJavascript("window.app&&app.onPause&&app.onPause()", null)
        web.onPause()
        super.onPause()
    }

    // ---------- scanare: rezultat → recunoaștere text pe fiecare pagină ----------
    private fun scanFail(msg: String) {
        val safe = msg.replace("\\", "\\\\").replace("'", "\\'").replace("\n", " ")
        js("app.scanFailed&&app.scanFailed('$safe')")
    }

    private fun handleScan(data: Intent?) {
        val res = GmsDocumentScanningResult.fromActivityResultIntent(data)
        val pages = res?.pages
        if (pages.isNullOrEmpty()) { scanFail("anulat"); return }
        thread {
            try {
                val rec = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
                val out = JSONArray()
                pages.forEachIndexed { i, page ->
                    js("app.scanProgress&&app.scanProgress(${i + 1},${pages.size})")
                    val img = InputImage.fromFilePath(this, page.imageUri)
                    val text = Tasks.await(rec.process(img))
                    val lines = JSONArray()
                    for (block in text.textBlocks) for (line in block.lines) {
                        val b = line.boundingBox ?: continue
                        val words = JSONArray()
                        for (el in line.elements) {
                            val wb = el.boundingBox ?: continue
                            words.put(JSONObject().put("t", el.text).put("x", wb.left).put("y", wb.top).put("w", wb.width()).put("h", wb.height()))
                        }
                        lines.put(JSONObject().put("t", line.text).put("x", b.left).put("y", b.top).put("w", b.width()).put("h", b.height()).put("words", words))
                    }
                    val p = JSONObject().put("w", img.width).put("h", img.height).put("lines", lines)
                    // pagină cu puțin text (schemă, desen) → păstrăm și poza, micșorată
                    if (scanKeepImages && text.text.length < 300) p.put("img", pageJpeg(page.imageUri))
                    out.put(p)
                }
                pendingScan = JSONObject().put("pages", out).toString()
                js("app.scanReady&&app.scanReady(${pages.size})")
            } catch (e: Exception) {
                scanFail("recunoașterea textului a eșuat: " + (e.message ?: ""))
            }
        }
    }

    private fun pageJpeg(uri: Uri): String {
        val bmp0 = contentResolver.openInputStream(uri).use { BitmapFactory.decodeStream(it) } ?: return ""
        val k = minOf(1f, 1000f / bmp0.width)
        val bmp = if (k < 1f) Bitmap.createScaledBitmap(bmp0, (bmp0.width * k).toInt(), (bmp0.height * k).toInt(), true) else bmp0
        val bo = ByteArrayOutputStream()
        bmp.compress(Bitmap.CompressFormat.JPEG, 80, bo)
        return "data:image/jpeg;base64," + Base64.encodeToString(bo.toByteArray(), Base64.NO_WRAP) + "|" + bmp.width + "x" + bmp.height
    }

    // ---------- seiful Android (Keystore) ----------
    private val bioPrefs by lazy { getSharedPreferences("bio", MODE_PRIVATE) }
    private val bioAlias = "openlibrary_unlock"

    private fun authenticators(): Int =
        if (Build.VERSION.SDK_INT >= 30) BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL
        else BiometricManager.Authenticators.BIOMETRIC_WEAK or BiometricManager.Authenticators.DEVICE_CREDENTIAL

    private fun bioKey(create: Boolean): SecretKey? {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(bioAlias, null) as? SecretKey)?.let { return it }
        if (!create) return null
        val b = KeyGenParameterSpec.Builder(bioAlias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setUserAuthenticationRequired(true)          // cheia se folosește DOAR după autentificarea proprietarului
            .setInvalidatedByBiometricEnrollment(false)
        if (Build.VERSION.SDK_INT >= 30) {
            b.setUserAuthenticationParameters(20, KeyProperties.AUTH_BIOMETRIC_STRONG or KeyProperties.AUTH_DEVICE_CREDENTIAL)
        } else {
            @Suppress("DEPRECATION") b.setUserAuthenticationValidityDurationSeconds(20)
        }
        val kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        kg.init(b.build())
        return kg.generateKey()
    }

    private fun disableBio() {
        bioPrefs.edit().clear().apply()
        try { KeyStore.getInstance("AndroidKeyStore").apply { load(null) }.deleteEntry(bioAlias) } catch (_: Exception) { }
    }

    private fun authenticate(title: String, onOk: () -> Unit, onFail: (String) -> Unit) {
        runOnUiThread {
            try {
                val prompt = BiometricPrompt(this, ContextCompat.getMainExecutor(this), object : BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) { onOk() }
                    override fun onAuthenticationError(code: Int, msg: CharSequence) { onFail(msg.toString()) }
                })
                val info = BiometricPrompt.PromptInfo.Builder()
                    .setTitle(title)
                    .setSubtitle("Amprentă, față sau codul de deblocare al telefonului")
                    .setAllowedAuthenticators(authenticators())
                    .build()
                prompt.authenticate(info)
            } catch (e: Exception) { onFail(e.message ?: "eroare") }
        }
    }

    private fun bioResult(kind: String, ok: Boolean, data: String) {
        val safe = data.replace("\\", "\\\\").replace("'", "\\'").replace("\n", " ")
        js("app.bioResult&&app.bioResult('$kind',$ok,'$safe')")
    }

    private fun initTts() {
        tts = TextToSpeech(this) { status ->
            if (status != TextToSpeech.SUCCESS) return@TextToSpeech
            val t = tts ?: return@TextToSpeech
            val ro = Locale("ro", "RO")
            val res = t.setLanguage(ro)
            if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                t.language = Locale.getDefault()
                js("app.ttsInfo&&app.ttsInfo('nolang')")
            }
            t.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(id: String) { js("app.ttsStart&&app.ttsStart('$id')") }
                override fun onDone(id: String) { js("app.ttsDone&&app.ttsDone('$id')") }
                @Deprecated("API vechi") override fun onError(id: String) { js("app.ttsDone&&app.ttsDone('$id')") }
            })
            ttsReady = true
        }
    }

    override fun onDestroy() {
        tts?.shutdown()
        tts = null
        super.onDestroy()
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
        if (fullscreen) applyFullscreen()
    }
}
