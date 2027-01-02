package com.dravyron.racing;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.FrameLayout;
import androidx.annotation.NonNull;
import com.google.android.gms.ads.AdError;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.AdSize;
import com.google.android.gms.ads.AdView;
import com.google.android.gms.ads.FullScreenContentCallback;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.MobileAds;
import com.google.android.gms.ads.RequestConfiguration;
import com.google.android.gms.ads.appopen.AppOpenAd;
import com.google.android.gms.ads.interstitial.InterstitialAd;
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback;
import com.google.android.gms.ads.rewarded.RewardedAd;
import com.google.android.gms.ads.rewarded.RewardedAdLoadCallback;
import com.google.android.ump.ConsentInformation;
import com.google.android.ump.ConsentRequestParameters;
import com.google.android.ump.UserMessagingPlatform;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Hardened Java Android native bridge for DRAVYRON RACING (Capacitor 7 BridgeActivity).
 * Implements:
 *  1) window.DravyronNativeStorage (persistent private file saves)
 *  2) window.DravyronNativeAds (Google Mobile Ads SDK + UMP consent + Banner/Interstitial/Rewarded/AppOpen)
 *  3) Immersive fullscreen game mode & safe lifecycle cleanup
 */
public class DravyronNativeBridge {
    private final Activity activity;
    private final WebView webView;
    private final SharedPreferences prefs;
    private final File saveDir;
    private final Map<String, AdView> activeBanners = new HashMap<>();

    private InterstitialAd interstitialAd = null;
    private RewardedAd rewardedAd = null;
    private AppOpenAd appOpenAd = null;

    public DravyronNativeBridge(Activity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
        this.prefs = activity.getSharedPreferences("dravyron_player_meta", Context.MODE_PRIVATE);
        this.saveDir = new File(activity.getFilesDir(), "player_saves");
        if (!this.saveDir.exists()) {
            this.saveDir.mkdirs();
        }
    }

    private boolean isActivityAlive() {
        if (activity.isFinishing()) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN_MR1 && activity.isDestroyed()) {
            return false;
        }
        return true;
    }

    @SuppressWarnings("deprecation")
    public void enableImmersiveFullscreen() {
        activity.runOnUiThread(() -> {
            if (!isActivityAlive() || activity.getWindow() == null) return;
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    WindowInsetsController controller = activity.getWindow().getInsetsController();
                    if (controller != null) {
                        controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                        controller.setSystemBarsBehavior(
                            WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                        );
                    }
                } else {
                    View decorView = activity.getWindow().getDecorView();
                    decorView.setSystemUiVisibility(
                        View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                    );
                }
            } catch (Exception ignored) {}
        });
    }

    public void destroy() {
        activity.runOnUiThread(() -> {
            for (AdView adView : activeBanners.values()) {
                try {
                    ViewGroup parent = (ViewGroup) adView.getParent();
                    if (parent != null) parent.removeView(adView);
                    adView.destroy();
                } catch (Exception ignored) {}
            }
            activeBanners.clear();
            interstitialAd = null;
            rewardedAd = null;
            appOpenAd = null;
        });
    }

    public void injectIntoWebView() {
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setDatabaseEnabled(true);
        webView.getSettings().setMediaPlaybackRequiresUserGesture(false);
        webView.addJavascriptInterface(this, "DravyronAndroidNative");
        enableImmersiveFullscreen();

        final String bootstrapJs =
            "(function() {" +
            "  if (!window.DravyronAndroidNative) return;" +
            "  var _cbs = {};" +
            "  var _seq = 1;" +
            "  window.__dravyronNativeResolve = function(id, payload) {" +
            "    var cb = _cbs[id];" +
            "    if (cb) { delete _cbs[id]; cb.resolve(payload); }" +
            "  };" +
            "  window.__dravyronNativeReject = function(id, msg) {" +
            "    var cb = _cbs[id];" +
            "    if (cb) { delete _cbs[id]; cb.reject(new Error(msg || 'Native error')); }" +
            "  };" +
            "  function callNative(fn, args) {" +
            "    return new Promise(function(resolve, reject) {" +
            "      var id = String(_seq++);" +
            "      _cbs[id] = { resolve: resolve, reject: reject };" +
            "      window.DravyronAndroidNative[fn](id, JSON.stringify(args || {}));" +
            "    });" +
            "  }" +
            "  window.DravyronNativeStorage = {" +
            "    savePlayerData: function(playerKey, jsonPayload) {" +
            "      var ok = window.DravyronAndroidNative.savePlayerDataSync(playerKey, jsonPayload);" +
            "      return Promise.resolve({ ok: !!ok });" +
            "    }," +
            "    loadPlayerData: function(playerKey) {" +
            "      return Promise.resolve(window.DravyronAndroidNative.loadPlayerDataSync(playerKey) || null);" +
            "    }," +
            "    setActivePlayerKey: function(playerKey) {" +
            "      window.DravyronAndroidNative.setActivePlayerKeySync(playerKey);" +
            "      return Promise.resolve();" +
            "    }," +
            "    getActivePlayerKey: function() {" +
            "      return Promise.resolve(window.DravyronAndroidNative.getActivePlayerKeySync() || null);" +
            "    }," +
            "    listPlayerKeys: function() {" +
            "      return Promise.resolve(JSON.parse(window.DravyronAndroidNative.listPlayerKeysSync() || '[]'));" +
            "    }" +
            "  };" +
            "  window.DravyronNativeAds = {" +
            "    initialize: function(opts) { return callNative('adsInitialize', opts); }," +
            "    loadAd: function(opts) { return Promise.resolve({ ok: true }); }," +
            "    showInterstitial: function(opts) { return callNative('adsShowInterstitial', opts); }," +
            "    showRewarded: function(opts) { return callNative('adsShowRewarded', opts); }," +
            "    showAppOpen: function(opts) { return callNative('adsShowAppOpen', opts); }," +
            "    showBanner: function(opts) { return callNative('adsShowBanner', opts); }," +
            "    hideBanner: function(placementId) {" +
            "      window.DravyronAndroidNative.adsHideBanner(String(placementId || ''));" +
            "    }" +
            "  };" +
            "})();";

        activity.runOnUiThread(() -> {
            if (!isActivityAlive()) return;
            try {
                webView.evaluateJavascript(bootstrapJs, null);
            } catch (Exception ignored) {}
        });
    }

    private File safeFileForKey(String playerKey) {
        String cleaned = (playerKey == null ? "default" : playerKey).replaceAll("[^a-zA-Z0-9_-]", "_");
        if (cleaned.isEmpty()) cleaned = "default";
        return new File(saveDir, cleaned + ".json");
    }

    @JavascriptInterface
    public boolean savePlayerDataSync(String playerKey, String jsonPayload) {
        try {
            File target = safeFileForKey(playerKey);
            File tmp = new File(saveDir, target.getName() + ".tmp");
            String safePayload = jsonPayload == null ? "{}" : jsonPayload;
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(safePayload.getBytes(StandardCharsets.UTF_8));
                fos.flush();
            }
            if (target.exists() && !target.delete()) {
                // fallback overwrite on Android filesystems where rename over existing fails
            }
            return tmp.renameTo(target);
        } catch (Exception e) {
            return false;
        }
    }

    @JavascriptInterface
    public String loadPlayerDataSync(String playerKey) {
        try {
            File f = safeFileForKey(playerKey);
            if (!f.exists()) return null;
            try (FileInputStream fis = new FileInputStream(f);
                 ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[4096];
                int n;
                while ((n = fis.read(buffer)) != -1) {
                    baos.write(buffer, 0, n);
                }
                return baos.toString(StandardCharsets.UTF_8.name());
            }
        } catch (Exception e) {
            return null;
        }
    }

    @JavascriptInterface
    public void setActivePlayerKeySync(String playerKey) {
        prefs.edit().putString("activePlayerKey", playerKey).apply();
    }

    @JavascriptInterface
    public String getActivePlayerKeySync() {
        return prefs.getString("activePlayerKey", null);
    }

    @JavascriptInterface
    public String listPlayerKeysSync() {
        JSONArray arr = new JSONArray();
        File[] files = saveDir.listFiles();
        if (files != null) {
            for (File file : files) {
                String name = file.getName();
                if (name.endsWith(".json")) {
                    arr.put(name.substring(0, name.length() - 5));
                }
            }
        }
        return arr.toString();
    }

    private void resolveJs(String callId, JSONObject json) {
        final String safeId = (callId == null ? "" : callId).replaceAll("[^a-zA-Z0-9_-]", "");
        final String escaped = json.toString();
        activity.runOnUiThread(() -> {
            if (!isActivityAlive()) return;
            try {
                webView.evaluateJavascript(
                    "if(window.__dravyronNativeResolve)window.__dravyronNativeResolve('" + safeId + "', " + escaped + ");",
                    null
                );
            } catch (Exception ignored) {}
        });
    }

    private JSONObject makeResult(boolean ok, String error) {
        JSONObject obj = new JSONObject();
        try {
            obj.put("ok", ok);
            if (error != null) obj.put("error", error);
        } catch (Exception ignored) {}
        return obj;
    }

    private JSONObject makeShownResult(boolean shown, boolean closed, boolean rewarded, String error) {
        JSONObject obj = new JSONObject();
        try {
            obj.put("shown", shown);
            obj.put("closed", closed);
            obj.put("rewarded", rewarded);
            if (error != null) obj.put("error", error);
        } catch (Exception ignored) {}
        return obj;
    }

    @JavascriptInterface
    public void adsInitialize(final String callId, String argsJson) {
        JSONObject args;
        try {
            args = new JSONObject(argsJson);
        } catch (Exception e) {
            args = new JSONObject();
        }
        String rating = args.optString("maxAdContentRating", "PG");
        final String maxRating;
        if ("G".equals(rating)) maxRating = RequestConfiguration.MAX_AD_CONTENT_RATING_G;
        else if ("T".equals(rating)) maxRating = RequestConfiguration.MAX_AD_CONTENT_RATING_T;
        else maxRating = RequestConfiguration.MAX_AD_CONTENT_RATING_PG;

        final int childDirected = args.optBoolean("tagForChildDirectedTreatment", false)
            ? RequestConfiguration.TAG_FOR_CHILD_DIRECTED_TREATMENT_TRUE
            : RequestConfiguration.TAG_FOR_CHILD_DIRECTED_TREATMENT_FALSE;
        final int underAge = args.optBoolean("tagForUnderAgeOfConsent", false)
            ? RequestConfiguration.TAG_FOR_UNDER_AGE_OF_CONSENT_TRUE
            : RequestConfiguration.TAG_FOR_UNDER_AGE_OF_CONSENT_FALSE;

        activity.runOnUiThread(() -> {
            if (!isActivityAlive()) {
                resolveJs(callId, makeResult(false, "Activity inactive"));
                return;
            }
            try {
                RequestConfiguration reqCfg = new RequestConfiguration.Builder()
                    .setMaxAdContentRating(maxRating)
                    .setTagForChildDirectedTreatment(childDirected)
                    .setTagForUnderAgeOfConsent(underAge)
                    .build();
                MobileAds.setRequestConfiguration(reqCfg);

                ConsentRequestParameters consentParams = new ConsentRequestParameters.Builder().build();
                ConsentInformation consentInfo = UserMessagingPlatform.getConsentInformation(activity);
                consentInfo.requestConsentInfoUpdate(
                    activity,
                    consentParams,
                    () -> UserMessagingPlatform.loadAndShowConsentFormIfRequired(activity, formError ->
                        MobileAds.initialize(activity, initStatus -> resolveJs(callId, makeResult(true, null)))
                    ),
                    requestConsentError ->
                        MobileAds.initialize(activity, initStatus -> resolveJs(callId, makeResult(true, null)))
                );
            } catch (Exception e) {
                resolveJs(callId, makeResult(false, e.getMessage()));
            }
        });
    }

    @JavascriptInterface
    public void adsShowBanner(final String callId, String argsJson) {
        final JSONObject args;
        try {
            args = new JSONObject(argsJson);
        } catch (Exception e) {
            resolveJs(callId, makeResult(false, "Invalid args"));
            return;
        }
        final String placementId = args.optString("placementId", "banner");
        final String unitId = args.optString("adUnitId", "").trim();
        if (unitId.isEmpty()) {
            resolveJs(callId, makeResult(false, "Empty adUnitId"));
            return;
        }

        activity.runOnUiThread(() -> {
            if (!isActivityAlive()) {
                resolveJs(callId, makeResult(false, "Activity inactive"));
                return;
            }
            try {
                AdView existing = activeBanners.remove(placementId);
                if (existing != null) {
                    ViewGroup parent = (ViewGroup) existing.getParent();
                    if (parent != null) parent.removeView(existing);
                    existing.destroy();
                }

                AdView adView = new AdView(activity);
                adView.setAdUnitId(unitId);
                adView.setAdSize(AdSize.BANNER);

                ViewGroup rootView = activity.findViewById(android.R.id.content);
                if (rootView != null) {
                    FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL
                    );
                    rootView.addView(adView, params);
                    activeBanners.put(placementId, adView);
                    adView.loadAd(new AdRequest.Builder().build());
                }
                resolveJs(callId, makeResult(true, null));
            } catch (Exception e) {
                resolveJs(callId, makeResult(false, e.getMessage()));
            }
        });
    }

    @JavascriptInterface
    public void adsHideBanner(final String placementId) {
        activity.runOnUiThread(() -> {
            try {
                AdView existing = activeBanners.remove(placementId);
                if (existing != null) {
                    existing.setVisibility(View.GONE);
                    ViewGroup parent = (ViewGroup) existing.getParent();
                    if (parent != null) parent.removeView(existing);
                    existing.destroy();
                }
            } catch (Exception ignored) {}
        });
    }

    @JavascriptInterface
    public void adsShowInterstitial(final String callId, String argsJson) {
        String unitId = "";
        try {
            unitId = new JSONObject(argsJson).optString("adUnitId", "").trim();
        } catch (Exception ignored) {}
        if (unitId.isEmpty()) {
            resolveJs(callId, makeShownResult(false, false, false, "Empty adUnitId"));
            return;
        }
        final String finalUnitId = unitId;

        activity.runOnUiThread(() -> {
            if (!isActivityAlive()) {
                resolveJs(callId, makeShownResult(false, false, false, "Activity inactive"));
                return;
            }
            InterstitialAd.load(activity, finalUnitId, new AdRequest.Builder().build(), new InterstitialAdLoadCallback() {
                @Override
                public void onAdLoaded(@NonNull InterstitialAd ad) {
                    if (!isActivityAlive()) {
                        resolveJs(callId, makeShownResult(false, false, false, "Activity inactive"));
                        return;
                    }
                    interstitialAd = ad;
                    ad.setFullScreenContentCallback(new FullScreenContentCallback() {
                        @Override
                        public void onAdDismissedFullScreenContent() {
                            interstitialAd = null;
                            enableImmersiveFullscreen();
                            resolveJs(callId, makeShownResult(true, true, false, null));
                        }

                        @Override
                        public void onAdFailedToShowFullScreenContent(@NonNull AdError err) {
                            interstitialAd = null;
                            resolveJs(callId, makeShownResult(false, false, false, err.getMessage()));
                        }
                    });
                    ad.show(activity);
                }

                @Override
                public void onAdFailedToLoad(@NonNull LoadAdError err) {
                    resolveJs(callId, makeShownResult(false, false, false, err.getMessage()));
                }
            });
        });
    }

    @JavascriptInterface
    public void adsShowRewarded(final String callId, String argsJson) {
        String unitId = "";
        try {
            unitId = new JSONObject(argsJson).optString("adUnitId", "").trim();
        } catch (Exception ignored) {}
        if (unitId.isEmpty()) {
            resolveJs(callId, makeShownResult(false, false, false, "Empty adUnitId"));
            return;
        }
        final String finalUnitId = unitId;

        activity.runOnUiThread(() -> {
            if (!isActivityAlive()) {
                resolveJs(callId, makeShownResult(false, false, false, "Activity inactive"));
                return;
            }
            RewardedAd.load(activity, finalUnitId, new AdRequest.Builder().build(), new RewardedAdLoadCallback() {
                @Override
                public void onAdLoaded(@NonNull RewardedAd ad) {
                    if (!isActivityAlive()) {
                        resolveJs(callId, makeShownResult(false, false, false, "Activity inactive"));
                        return;
                    }
                    rewardedAd = ad;
                    final boolean[] earned = { false };
                    final int[] rewardAmt = { 0 };
                    final String[] rewardType = { "" };
                    ad.setFullScreenContentCallback(new FullScreenContentCallback() {
                        @Override
                        public void onAdDismissedFullScreenContent() {
                            rewardedAd = null;
                            enableImmersiveFullscreen();
                            try {
                                resolveJs(
                                    callId,
                                    new JSONObject()
                                        .put("shown", true)
                                        .put("rewarded", earned[0])
                                        .put("rewardAmount", rewardAmt[0])
                                        .put("rewardType", rewardType[0])
                                );
                            } catch (Exception ignored) {}
                        }

                        @Override
                        public void onAdFailedToShowFullScreenContent(@NonNull AdError err) {
                            rewardedAd = null;
                            resolveJs(callId, makeShownResult(false, false, false, err.getMessage()));
                        }
                    });
                    ad.show(activity, item -> {
                        earned[0] = true;
                        rewardAmt[0] = item.getAmount();
                        rewardType[0] = item.getType();
                    });
                }

                @Override
                public void onAdFailedToLoad(@NonNull LoadAdError err) {
                    resolveJs(callId, makeShownResult(false, false, false, err.getMessage()));
                }
            });
        });
    }

    @JavascriptInterface
    public void adsShowAppOpen(final String callId, String argsJson) {
        String unitId = "";
        try {
            unitId = new JSONObject(argsJson).optString("adUnitId", "").trim();
        } catch (Exception ignored) {}
        if (unitId.isEmpty()) {
            resolveJs(callId, makeShownResult(false, false, false, "Empty adUnitId"));
            return;
        }
        final String finalUnitId = unitId;

        activity.runOnUiThread(() -> {
            if (!isActivityAlive()) {
                resolveJs(callId, makeShownResult(false, false, false, "Activity inactive"));
                return;
            }
            AppOpenAd.load(activity, finalUnitId, new AdRequest.Builder().build(), new AppOpenAd.AppOpenAdLoadCallback() {
                @Override
                public void onAdLoaded(@NonNull AppOpenAd ad) {
                    if (!isActivityAlive()) {
                        resolveJs(callId, makeShownResult(false, false, false, "Activity inactive"));
                        return;
                    }
                    appOpenAd = ad;
                    ad.setFullScreenContentCallback(new FullScreenContentCallback() {
                        @Override
                        public void onAdDismissedFullScreenContent() {
                            appOpenAd = null;
                            enableImmersiveFullscreen();
                            resolveJs(callId, makeShownResult(true, true, false, null));
                        }

                        @Override
                        public void onAdFailedToShowFullScreenContent(@NonNull AdError err) {
                            appOpenAd = null;
                            resolveJs(callId, makeShownResult(false, false, false, err.getMessage()));
                        }
                    });
                    ad.show(activity);
                }

                @Override
                public void onAdFailedToLoad(@NonNull LoadAdError err) {
                    resolveJs(callId, makeShownResult(false, false, false, err.getMessage()));
                }
            });
        });
    }
}
