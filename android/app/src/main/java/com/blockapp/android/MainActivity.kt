package com.blockapp.android

import android.Manifest
import android.annotation.SuppressLint
import android.content.ComponentCallbacks2
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.ViewGroup
import android.webkit.GeolocationPermissions
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.webkit.WebViewAssetLoader
import com.blockapp.android.admin.DeviceAdminHelper
import com.blockapp.android.sync.KeelBridge
import com.blockapp.android.ui.OnboardingScreen
import com.blockapp.android.ui.ReelEngineScreen
import com.blockapp.android.ui.RemoveProtectionScreen
import com.blockapp.android.ui.theme.BlockAppTheme

/**
 * The shared Canopy UI (ui/, bundled into assets/ui by `make sync`) in a WebView, plus the three
 * screens that have to be native: setup (it walks Android's restricted-settings dance),
 * Remove protection (it drops Device Admin in-process and must always be reachable, invariant 1)
 * and the reel engine's counting settings.
 *
 * Every native screen goes back to the hub in one step, and the hub reaches Remove protection
 * from Devices → This phone, so back can never strand anyone on it.
 */
private enum class Screen { Hub, Setup, RemoveProtection, ReelEngine }

class MainActivity : ComponentActivity() {

    private val requestNotificationPermission =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { /* best-effort */ }

    private var screen by mutableStateOf(Screen.Hub)
    private var web: WebView? = null

    /** Bumped to throw away the hub's WebView and build a fresh one (see [releaseWebView]). */
    private var webGen by mutableIntStateOf(0)
    private var stopped = false
    private var lastRendererGone = 0L
    private val main = Handler(Looper.getMainLooper())
    private val releaseIdleWeb = Runnable { releaseWebView(rebuild = false) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestNotificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        if (DeviceAdminHelper.requiresSetup(this)) screen = Screen.Setup
        setContent {
            BlockAppTheme {
                Surface {
                    BackHandler(enabled = screen != Screen.Hub) { screen = Screen.Hub }
                    when (screen) {
                        Screen.Hub -> Hub()
                        Screen.Setup -> OnboardingScreen(
                            onBack = { screen = Screen.Hub },
                            onDone = { screen = Screen.Hub },
                            onRemoveProtection = { screen = Screen.RemoveProtection },
                        )
                        Screen.RemoveProtection -> RemoveProtectionScreen(onDone = { screen = Screen.Hub })
                        Screen.ReelEngine -> ReelEngineScreen(onBack = { screen = Screen.Hub })
                    }
                }
            }
        }
    }

    @Composable
    private fun Hub() {
        BackHandler(enabled = web?.canGoBack() == true) { web?.goBack() }
        // Keyed so a released WebView (renderer gone, or idle in the background) is replaced by
        // a fresh one instead of the AndroidView holding on to a destroyed instance.
        key(webGen) {
            AndroidView(
                modifier = Modifier.fillMaxSize().systemBarsPadding(),
                factory = { obtainWebView().also { (it.parent as? ViewGroup)?.removeView(it) } },
            )
        }
    }

    /**
     * Lets go of the hub's WebView and its memory. Called when its renderer died, when the hub
     * has been out of sight for [WEB_IDLE_RELEASE_MS], and on real memory pressure while out of
     * sight. This process also runs the accessibility service and KeelSync, and a WebView it
     * holds for nobody is the biggest thing in it: OEM background killers (MIUI, ColorOS) pick
     * processes by size, and killing this one switches enforcement off until the next start.
     *
     * With [rebuild] the hub builds a new one at once (it is on screen); otherwise the next
     * [onStart] does, so a hidden hub never reloads the page for nobody.
     */
    private fun releaseWebView(rebuild: Boolean) {
        val v = web ?: return
        web = null
        (v.parent as? ViewGroup)?.removeView(v)
        runCatching { v.destroy() }
        if (rebuild) webGen++
    }


    private var pendingGeo: Pair<String, GeolocationPermissions.Callback>? = null
    private val askLocation = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        pendingGeo?.let { (origin, cb) -> cb.invoke(origin, granted, false) }
        pendingGeo = null
    }

    /** One WebView for the activity's life, so leaving for setup and back doesn't reload the UI. */
    @SuppressLint("SetJavaScriptEnabled")
    private fun obtainWebView(): WebView {
        web?.let { return it }
        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
        val view = WebView(this)
        view.setBackgroundColor(Color.parseColor("#070A08"))
        // pauseTimers() in onPause is process-wide and outlives the WebView it was called on, so
        // a WebView built after a release would start with every JS timer frozen.
        view.resumeTimers()
        // Out of sight, the page's renderer may be killed first when memory is short, instead of
        // this process; onRenderProcessGone below rebuilds it.
        view.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_BOUND, true)
        view.settings.javaScriptEnabled = true
        view.settings.domStorageEnabled = true
        view.settings.allowFileAccess = false
        view.settings.allowContentAccess = false
        // Debug builds only: lets the UI (an https asset origin) reach a dev keel-server over
        // plain http on the emulator host. Release keeps the default, which blocks it. Also
        // opens the WebView to chrome://inspect: a bridge or fetch failure in the UI is
        // otherwise invisible on the phone, since nothing surfaces the page's console.
        if (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) {
            view.settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
            WebView.setWebContentsDebuggingEnabled(true)
        }
        view.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(v: WebView, request: WebResourceRequest): WebResourceResponse? =
                loader.shouldInterceptRequest(request.url)

            // Without this override, a renderer killed for memory in the background (or one
            // that crashed) kills the whole app process, and with it the accessibility service:
            // enforcement off until the next start. Here the dead WebView is dropped and the hub
            // builds a new one. A second death within [RENDERER_RETRY_MS] waits that long before
            // the next try, so a renderer that crashes on load can't spin in a tight loop.
            override fun onRenderProcessGone(v: WebView, detail: RenderProcessGoneDetail): Boolean {
                Log.w(TAG, "WebView renderer gone (crashed=${detail.didCrash()})")
                val now = SystemClock.elapsedRealtime()
                val again = now - lastRendererGone < RENDERER_RETRY_MS
                lastRendererGone = now
                if (v === web) {
                    releaseWebView(rebuild = !stopped && !again)
                    if (again) main.postDelayed({ if (web == null && !stopped) webGen++ }, RENDERER_RETRY_MS)
                } else {
                    (v.parent as? ViewGroup)?.removeView(v)
                    runCatching { v.destroy() }
                }
                return true
            }

            // Only the bundled UI runs in here, next to the bridge; any other page opens in the
            // browser, where it can't call KeelAndroid.
            override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest): Boolean {
                if (request.url.host == ASSET_HOST) return false
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                return true
            }
        }
        // The UI asks for a coarse position for the grove's live weather. Granted only with the
        // app's own location permission; refused, the UI falls back to a city or the IP.
        view.settings.setGeolocationEnabled(true)
        view.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
                if (ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
                    callback.invoke(origin, true, false)
                } else {
                    pendingGeo = origin to callback
                    askLocation.launch(Manifest.permission.ACCESS_COARSE_LOCATION)
                }
            }
        }
        view.addJavascriptInterface(
            KeelBridge(this) { target ->
                runOnUiThread {
                    screen = when (target) {
                        "removeProtection" -> Screen.RemoveProtection
                        "reelEngine" -> Screen.ReelEngine
                        else -> Screen.Setup
                    }
                }
            },
            "KeelAndroid",
        )
        view.loadUrl(Uri.parse("https://$ASSET_HOST/assets/ui/index.html").toString())
        web = view
        return view
    }

    override fun onStart() {
        super.onStart()
        stopped = false
        main.removeCallbacks(releaseIdleWeb)
        if (web == null) webGen++
    }

    override fun onStop() {
        stopped = true
        main.removeCallbacks(releaseIdleWeb)
        main.postDelayed(releaseIdleWeb, WEB_IDLE_RELEASE_MS)
        super.onStop()
    }

    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        // The system says this process is on its background list: give the page back now
        // rather than in ten minutes.
        if (stopped && level >= ComponentCallbacks2.TRIM_MEMORY_BACKGROUND) releaseWebView(rebuild = false)
    }

    override fun onResume() {
        super.onResume()
        web?.onResume()
        web?.resumeTimers()
        (application as BlockApplication).onAppForeground()
    }

    override fun onPause() {
        // onPause alone stops rendering but not JavaScript: the UI's clocks, polling and
        // socket kept the CPU awake with the app in the background. Enforcement and sync are
        // native (KeelSync, the accessibility service) and don't need the page.
        web?.onPause()
        web?.pauseTimers()
        super.onPause()
    }

    override fun onDestroy() {
        main.removeCallbacks(releaseIdleWeb)
        web?.destroy()
        web = null
        super.onDestroy()
    }

    private companion object {
        const val TAG = "MainActivity"
        const val ASSET_HOST = "appassets.androidplatform.net"

        /**
         * How long the hub may sit out of sight before its WebView is released. Coming back
         * after that costs a reload (well under a second from local assets); keeping it costs
         * the process ~100MB the whole time. Same idea as the desktop app destroying its window
         * after ten minutes closed.
         */
        const val WEB_IDLE_RELEASE_MS = 10 * 60_000L

        /** A second renderer death this soon after the first waits this long before a rebuild. */
        const val RENDERER_RETRY_MS = 10_000L
    }
}
