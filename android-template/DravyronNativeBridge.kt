package com.dravyron.racing

import android.app.Activity
import android.content.Context
import android.webkit.JavascriptInterface
import android.webkit.WebView
import com.google.android.gms.ads.AdError
import com.google.android.gms.ads.AdRequest
import com.google.android.gms.ads.FullScreenContentCallback
import com.google.android.gms.ads.LoadAdError
import com.google.android.gms.ads.MobileAds
import com.google.android.gms.ads.RequestConfiguration
import com.google.android.gms.ads.appopen.AppOpenAd
import com.google.android.gms.ads.interstitial.InterstitialAd
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback
import com.google.android.gms.ads.rewarded.RewardedAd
import com.google.android.gms.ads.rewarded.RewardedAdLoadCallback
import com.google.android.ump.ConsentInformation
import com.google.android.ump.ConsentRequestParameters
import com.google.android.ump.UserMessagingPlatform
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Drop-in Android Kotlin bridge for DRAVYRON RACING.
 * Implements BOTH:
 *  1) Persistent per-player local device storage (`window.DravyronNativeStorage`) in private app filesDir
 *  2) Official Google Mobile Ads SDK + UMP privacy consent (`window.DravyronNativeAds`)
 *
 * Attach inside MainActivity after WebView initialization:
 *   val bridge = DravyronNativeBridge(this, bridge.webView)
 *   bridge.injectIntoWebView()
 */
class DravyronNativeBridge(
    private val activity: Activity,
    private val webView: WebView
) {
    private val prefs = activity.getSharedPreferences("dravyron_player_meta", Context.MODE_PRIVATE)
    private val saveDir: File = File(activity.filesDir, "player_saves").apply { mkdirs() }

    private var interstitialAd: InterstitialAd? = null
    private var rewardedAd: RewardedAd? = null
    private var appOpenAd: AppOpenAd? = null

    fun injectIntoWebView() {
        webView.settings.domStorageEnabled = true
        webView.settings.databaseEnabled = true
        webView.addJavascriptInterface(this, "DravyronAndroidNative")

        // Expose the async JS interfaces expected by src/game/adManager.ts & src/game/playerLocalStorage.ts
        val bootstrapJs = """
            (function() {
              if (!window.DravyronAndroidNative) return;
              var _cbs = {};
              var _seq = 1;
              window.__dravyronNativeResolve = function(id, payload) {
                var cb = _cbs[id];
                if (cb) { delete _cbs[id]; cb.resolve(payload); }
              };
              window.__dravyronNativeReject = function(id, msg) {
                var cb = _cbs[id];
                if (cb) { delete _cbs[id]; cb.reject(new Error(msg || 'Native error')); }
              };
              function callNative(fn, args) {
                return new Promise(function(resolve, reject) {
                  var id = String(_seq++);
                  _cbs[id] = { resolve: resolve, reject: reject };
                  window.DravyronAndroidNative[fn](id, JSON.stringify(args || {}));
                });
              }

              window.DravyronNativeStorage = {
                savePlayerData: function(playerKey, jsonPayload) {
                  var ok = window.DravyronAndroidNative.savePlayerDataSync(playerKey, jsonPayload);
                  return Promise.resolve({ ok: !!ok });
                },
                loadPlayerData: function(playerKey) {
                  return Promise.resolve(window.DravyronAndroidNative.loadPlayerDataSync(playerKey) || null);
                },
                setActivePlayerKey: function(playerKey) {
                  window.DravyronAndroidNative.setActivePlayerKeySync(playerKey);
                  return Promise.resolve();
                },
                getActivePlayerKey: function() {
                  return Promise.resolve(window.DravyronAndroidNative.getActivePlayerKeySync() || null);
                },
                listPlayerKeys: function() {
                  return Promise.resolve(JSON.parse(window.DravyronAndroidNative.listPlayerKeysSync() || '[]'));
                }
              };

              window.DravyronNativeAds = {
                initialize: function(opts) { return callNative('adsInitialize', opts); },
                loadAd: function(opts) { return Promise.resolve({ ok: true }); },
                showInterstitial: function(opts) { return callNative('adsShowInterstitial', opts); },
                showRewarded: function(opts) { return callNative('adsShowRewarded', opts); },
                showAppOpen: function(opts) { return callNative('adsShowAppOpen', opts); }
              };
            })();
        """.trimIndent()
        activity.runOnUiThread {
            webView.evaluateJavascript(bootstrapJs, null)
        }
    }

    // ---------------------------------------------------------
    // 1) Android Persistent Per-Player File Storage
    // ---------------------------------------------------------
    private fun safeFileForKey(playerKey: String): File {
        val cleaned = playerKey.replace(Regex("[^a-zA-Z0-9_-]"), "_")
        return File(saveDir, "$cleaned.json")
    }

    @JavascriptInterface
    fun savePlayerDataSync(playerKey: String, jsonPayload: String): Boolean {
        return try {
            val target = safeFileForKey(playerKey)
            val tmp = File(saveDir, "${target.name}.tmp")
            tmp.writeText(jsonPayload, Charsets.UTF_8)
            tmp.renameTo(target)
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun loadPlayerDataSync(playerKey: String): String? {
        return try {
            val f = safeFileForKey(playerKey)
            if (f.exists()) f.readText(Charsets.UTF_8) else null
        } catch (_: Exception) {
            null
        }
    }

    @JavascriptInterface
    fun setActivePlayerKeySync(playerKey: String) {
        prefs.edit().putString("activePlayerKey", playerKey).apply()
    }

    @JavascriptInterface
    fun getActivePlayerKeySync(): String? = prefs.getString("activePlayerKey", null)

    @JavascriptInterface
    fun listPlayerKeysSync(): String {
        val arr = JSONArray()
        saveDir.listFiles()?.forEach { file ->
            if (file.extension == "json") {
                arr.put(file.nameWithoutExtension)
            }
        }
        return arr.toString()
    }

    // ---------------------------------------------------------
    // 2) Official Google Mobile Ads SDK + UMP Consent
    // ---------------------------------------------------------
    private fun resolveJs(callId: String, json: JSONObject) {
        val escaped = json.toString()
        activity.runOnUiThread {
            webView.evaluateJavascript("window.__dravyronNativeResolve('$callId', $escaped);", null)
        }
    }

    @JavascriptInterface
    fun adsInitialize(callId: String, argsJson: String) {
        val args = JSONObject(argsJson)
        val maxRating = when (args.optString("maxAdContentRating", "PG")) {
            "G" -> RequestConfiguration.MAX_AD_CONTENT_RATING_G
            "T" -> RequestConfiguration.MAX_AD_CONTENT_RATING_T
            else -> RequestConfiguration.MAX_AD_CONTENT_RATING_PG
        }
        val childDirected = if (args.optBoolean("tagForChildDirectedTreatment", false))
            RequestConfiguration.TAG_FOR_CHILD_DIRECTED_TREATMENT_TRUE
        else RequestConfiguration.TAG_FOR_CHILD_DIRECTED_TREATMENT_FALSE

        val underAge = if (args.optBoolean("tagForUnderAgeOfConsent", false))
            RequestConfiguration.TAG_FOR_UNDER_AGE_OF_CONSENT_TRUE
        else RequestConfiguration.TAG_FOR_UNDER_AGE_OF_CONSENT_FALSE

        activity.runOnUiThread {
            val reqCfg = RequestConfiguration.Builder()
                .setMaxAdContentRating(maxRating)
                .setTagForChildDirectedTreatment(childDirected)
                .setTagForUnderAgeOfConsent(underAge)
                .build()
            MobileAds.setRequestConfiguration(reqCfg)

            val consentParams = ConsentRequestParameters.Builder().build()
            val consentInfo: ConsentInformation = UserMessagingPlatform.getConsentInformation(activity)
            consentInfo.requestConsentInfoUpdate(activity, consentParams, {
                UserMessagingPlatform.loadAndShowConsentFormIfRequired(activity) {
                    MobileAds.initialize(activity) {
                        resolveJs(callId, JSONObject().put("ok", true))
                    }
                }
            }, {
                MobileAds.initialize(activity) {
                    resolveJs(callId, JSONObject().put("ok", true))
                }
            })
        }
    }

    @JavascriptInterface
    fun adsShowInterstitial(callId: String, argsJson: String) {
        val unitId = JSONObject(argsJson).optString("adUnitId")
        activity.runOnUiThread {
            InterstitialAd.load(activity, unitId, AdRequest.Builder().build(), object : InterstitialAdLoadCallback() {
                override fun onAdLoaded(ad: InterstitialAd) {
                    interstitialAd = ad
                    ad.fullScreenContentCallback = object : FullScreenContentCallback() {
                        override fun onAdDismissedFullScreenContent() {
                            interstitialAd = null
                            resolveJs(callId, JSONObject().put("shown", true).put("closed", true))
                        }
                        override fun onAdFailedToShowFullScreenContent(err: AdError) {
                            interstitialAd = null
                            resolveJs(callId, JSONObject().put("shown", false).put("closed", false).put("error", err.message))
                        }
                    }
                    ad.show(activity)
                }
                override fun onAdFailedToLoad(err: LoadAdError) {
                    resolveJs(callId, JSONObject().put("shown", false).put("closed", false).put("error", err.message))
                }
            })
        }
    }

    @JavascriptInterface
    fun adsShowRewarded(callId: String, argsJson: String) {
        val unitId = JSONObject(argsJson).optString("adUnitId")
        activity.runOnUiThread {
            RewardedAd.load(activity, unitId, AdRequest.Builder().build(), object : RewardedAdLoadCallback() {
                override fun onAdLoaded(ad: RewardedAd) {
                    rewardedAd = ad
                    var earned = false
                    var rewardAmt = 0
                    var rewardType = ""
                    ad.fullScreenContentCallback = object : FullScreenContentCallback() {
                        override fun onAdDismissedFullScreenContent() {
                            rewardedAd = null
                            resolveJs(
                                callId,
                                JSONObject()
                                    .put("shown", true)
                                    .put("rewarded", earned)
                                    .put("rewardAmount", rewardAmt)
                                    .put("rewardType", rewardType)
                            )
                        }
                        override fun onAdFailedToShowFullScreenContent(err: AdError) {
                            rewardedAd = null
                            resolveJs(callId, JSONObject().put("shown", false).put("rewarded", false).put("error", err.message))
                        }
                    }
                    // ONLY set earned = true inside official OnUserEarnedRewardListener
                    ad.show(activity) { item ->
                        earned = true
                        rewardAmt = item.amount
                        rewardType = item.type
                    }
                }
                override fun onAdFailedToLoad(err: LoadAdError) {
                    resolveJs(callId, JSONObject().put("shown", false).put("rewarded", false).put("error", err.message))
                }
            })
        }
    }

    @JavascriptInterface
    fun adsShowAppOpen(callId: String, argsJson: String) {
        val unitId = JSONObject(argsJson).optString("adUnitId")
        activity.runOnUiThread {
            AppOpenAd.load(activity, unitId, AdRequest.Builder().build(), object : AppOpenAd.AppOpenAdLoadCallback() {
                override fun onAdLoaded(ad: AppOpenAd) {
                    appOpenAd = ad
                    ad.fullScreenContentCallback = object : FullScreenContentCallback() {
                        override fun onAdDismissedFullScreenContent() {
                            appOpenAd = null
                            resolveJs(callId, JSONObject().put("shown", true))
                        }
                        override fun onAdFailedToShowFullScreenContent(err: AdError) {
                            appOpenAd = null
                            resolveJs(callId, JSONObject().put("shown", false).put("error", err.message))
                        }
                    }
                    ad.show(activity)
                }
                override fun onAdFailedToLoad(err: LoadAdError) {
                    resolveJs(callId, JSONObject().put("shown", false).put("error", err.message))
                }
            })
        }
    }
}
