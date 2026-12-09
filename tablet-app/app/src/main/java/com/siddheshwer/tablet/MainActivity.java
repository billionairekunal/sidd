package com.siddheshwer.tablet;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbManager;
import android.net.Uri;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.File;
import java.nio.file.Files;

/**
 * The tablet app = our live website in a full-screen browser, plus what Chrome can't do on most tablets:
 *  - window.SiddUsb: open a USB (UVC) webcam (UsbCameraActivity) and hand the photo to the page
 *  - window.print(): Android's print screen (a WebView ignores print() by itself)
 * Website changes show up without a new APK; only this file or UsbCameraActivity need a new build.
 */
public class MainActivity extends Activity {
    static final String HOST = "sidd-silk.vercel.app";
    static final String START = "https://" + HOST + "/lrs/new";
    private static final int REQ_USB_PHOTO = 1, REQ_FILES = 2, REQ_CAMERA = 3;

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest pendingCam;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        // debug builds only: lets a PC inspect the page (chrome://inspect)
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true); // the login token is in localStorage
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUserAgentString(s.getUserAgentString() + " SiddTablet/1");
        web.addJavascriptInterface(new Bridge(), "SiddUsb");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (HOST.equals(r.getUrl().getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (Exception ignored) { }
                return true; // other sites never open inside the app (they would see window.SiddUsb)
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                v.evaluateJavascript("window.print = function () { SiddUsb.print(); };", null);
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override // the website's own camera (DocCamera, attendance selfie) uses getUserMedia
            public void onPermissionRequest(PermissionRequest req) {
                runOnUiThread(() -> {
                    if (!HOST.equals(req.getOrigin().getHost())) { req.deny(); return; }
                    if (hasCameraPermission()) { req.grant(req.getResources()); return; }
                    pendingCam = req;
                    requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
                });
            }

            @Override // <input type="file">: Upload / Take photo buttons
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*");
                if (p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try { startActivityForResult(Intent.createChooser(i, "Pick photo"), REQ_FILES); }
                catch (Exception e) { fileCallback = null; return false; }
                return true;
            }
        });

        if (saved != null) web.restoreState(saved);
        else web.loadUrl(START);
    }

    boolean hasCameraPermission() {
        return checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        if (code == REQ_CAMERA && pendingCam != null) {
            if (hasCameraPermission()) pendingCam.grant(pendingCam.getResources()); else pendingCam.deny();
            pendingCam = null;
        }
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        if (code == REQ_USB_PHOTO) {
            web.evaluateJavascript("window.onSiddUsbPhoto && window.onSiddUsbPhoto(" + (result == RESULT_OK) + ")", null);
        } else if (code == REQ_FILES && fileCallback != null) {
            Uri[] uris = null;
            if (result == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    uris = new Uri[data.getClipData().getItemCount()];
                    for (int i = 0; i < uris.length; i++) uris[i] = data.getClipData().getItemAt(i).getUri();
                } else if (data.getData() != null) uris = new Uri[]{data.getData()};
            }
            fileCallback.onReceiveValue(uris);
            fileCallback = null;
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack(); else super.onBackPressed();
    }

    static boolean isWebcam(UsbDevice d) {
        if (d.getDeviceClass() == 14) return true; // 14 = USB video class
        for (int i = 0; i < d.getInterfaceCount(); i++) if (d.getInterface(i).getInterfaceClass() == 14) return true;
        return false;
    }

    /** What the website can call: window.SiddUsb.* (only on our own site, see shouldOverrideUrlLoading). */
    class Bridge {
        @JavascriptInterface
        public boolean hasCamera() {
            UsbManager m = (UsbManager) getSystemService(Context.USB_SERVICE);
            for (UsbDevice d : m.getDeviceList().values()) if (isWebcam(d)) return true;
            return false;
        }

        @JavascriptInterface
        public void open() {
            runOnUiThread(() -> startActivityForResult(new Intent(MainActivity.this, UsbCameraActivity.class), REQ_USB_PHOTO));
        }

        /** The last USB photo as base64 JPEG ("" if none); read once, then deleted. */
        @JavascriptInterface
        public String photo() {
            File f = UsbCameraActivity.photoFile(MainActivity.this);
            try {
                String b64 = Base64.encodeToString(Files.readAllBytes(f.toPath()), Base64.NO_WRAP);
                f.delete();
                return b64;
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public int version() { return 1; }

        @JavascriptInterface
        public void print() {
            runOnUiThread(() -> {
                PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                pm.print("Siddheshwer LR", web.createPrintDocumentAdapter("Siddheshwer LR"),
                        new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build());
            });
        }
    }
}
