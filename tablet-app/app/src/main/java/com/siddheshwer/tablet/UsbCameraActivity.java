package com.siddheshwer.tablet;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.hardware.usb.UsbDevice;
import android.os.Bundle;
import android.view.Gravity;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.View;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.TextView;


import com.herohan.uvcapp.CameraHelper;
import com.herohan.uvcapp.ICameraHelper;
import com.herohan.uvcapp.ImageCapture;
import com.serenegiant.usb.Size;
import com.serenegiant.usb.UVCCamera;

import java.io.File;

/**
 * Full-screen USB webcam: live picture + one big button. The photo goes to cache/usb-photo.jpg,
 * then MainActivity hands it to the website (SiddUsb.photo()).
 */
public class UsbCameraActivity extends Activity {
    private ICameraHelper helper;
    private SurfaceView preview;
    private TextView status;
    private Button shutter;
    private boolean selected;

    static File photoFile(Context c) { return new File(c.getCacheDir(), "usb-photo.jpg"); }

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        preview = new SurfaceView(this);
        root.addView(preview, new FrameLayout.LayoutParams(-1, -1, Gravity.CENTER));

        status = new TextView(this);
        status.setTextColor(Color.WHITE);
        status.setTextSize(20);
        status.setGravity(Gravity.CENTER);
        status.setText("Opening the USB webcam…");
        root.addView(status, new FrameLayout.LayoutParams(-1, -2, Gravity.CENTER));

        Button close = new Button(this);
        close.setText("✕  Close");
        close.setOnClickListener(v -> finish());
        root.addView(close, new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.END));

        shutter = new Button(this);
        shutter.setText("Take photo");
        shutter.setTextSize(22);
        shutter.setTextColor(Color.WHITE);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xFF0F6E78);
        bg.setCornerRadius(60);
        shutter.setBackground(bg);
        shutter.setEnabled(false);
        shutter.setAlpha(0.5f);
        shutter.setOnClickListener(v -> take());
        FrameLayout.LayoutParams sp = new FrameLayout.LayoutParams(dp(260), dp(72), Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        sp.bottomMargin = dp(28);
        root.addView(shutter, sp);
        setContentView(root);

        preview.getHolder().addCallback(new SurfaceHolder.Callback() {
            public void surfaceCreated(SurfaceHolder h) { if (helper != null && helper.isCameraOpened()) helper.addSurface(h.getSurface(), false); }
            public void surfaceChanged(SurfaceHolder h, int f, int w, int ht) { }
            public void surfaceDestroyed(SurfaceHolder h) { if (helper != null) helper.removeSurface(h.getSurface()); }
        });
    }

    int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    @Override
    protected void onStart() {
        super.onStart();
        // Android 9+ needs the CAMERA permission for USB webcams too
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) start();
        else requestPermissions(new String[]{Manifest.permission.CAMERA}, 1);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) start();
        else status.setText("Camera is blocked.\nSettings → Apps → Siddheshwer LR → Permissions → Camera → Allow.");
    }

    @Override
    protected void onStop() {
        super.onStop();
        if (helper != null) { helper.release(); helper = null; }
        selected = false;
    }

    void start() {
        if (helper != null) return;
        boolean any = false;
        for (UsbDevice d : ((android.hardware.usb.UsbManager) getSystemService(USB_SERVICE)).getDeviceList().values()) any |= MainActivity.isWebcam(d);
        if (!any) status.setText("No USB webcam found.\nPlug it in with the OTG cable - it opens by itself.");
        helper = new CameraHelper();
        helper.setStateCallback(callback);
    }

    void select(UsbDevice d) {
        if (selected || helper == null || !MainActivity.isWebcam(d)) return;
        selected = true;
        status.setText("Tap OK / Allow to let the app use the webcam");
        helper.selectDevice(d); // Android asks "Allow Siddheshwer LR to access the USB device?"
    }

    /** Biggest MJPEG size the webcam offers (2K webcam: 2560 x 1440). */
    Size biggest() {
        Size best = null;
        for (Size s : helper.getSupportedSizeList())
            if (s.type == UVCCamera.UVC_VS_FRAME_MJPEG && (best == null || s.width * s.height > best.width * best.height)) best = s;
        return best;
    }

    private final ICameraHelper.StateCallback callback = new ICameraHelper.StateCallback() {
        public void onAttach(UsbDevice d) { select(d); }

        public void onDeviceOpen(UsbDevice d, boolean first) { helper.openCamera(); }

        public void onCameraOpen(UsbDevice d) {
            Size best = biggest();
            Size now = helper.getPreviewSize();
            if (best != null && (now == null || best.width * best.height > now.width * now.height)) helper.setPreviewSize(best);
            helper.startPreview();
            Size s = helper.getPreviewSize();
            if (s != null) fit(s.width, s.height);
            if (preview.getHolder().getSurface().isValid()) helper.addSurface(preview.getHolder().getSurface(), false);
            status.setVisibility(View.GONE);
            shutter.setEnabled(true);
            shutter.setAlpha(1f);
        }

        public void onCameraClose(UsbDevice d) {
            if (helper != null) helper.removeSurface(preview.getHolder().getSurface());
            shutter.setEnabled(false);
            shutter.setAlpha(0.5f);
        }

        public void onDeviceClose(UsbDevice d) { }

        public void onDetach(UsbDevice d) {
            selected = false;
            status.setVisibility(View.VISIBLE);
            status.setText("Webcam unplugged. Plug it in again.");
        }

        public void onCancel(UsbDevice d) {
            selected = false;
            status.setVisibility(View.VISIBLE);
            status.setText("Webcam not allowed. Close and try again, then tap OK.");
        }
    };

    /** Keep the picture's shape (no stretching) inside the screen. */
    void fit(int w, int h) {
        View root = (View) preview.getParent();
        int W = root.getWidth(), H = root.getHeight();
        if (W == 0 || H == 0) return;
        float k = Math.min(W / (float) w, H / (float) h);
        preview.setLayoutParams(new FrameLayout.LayoutParams(Math.round(w * k), Math.round(h * k), Gravity.CENTER));
    }

    void take() {
        if (helper == null) return;
        shutter.setEnabled(false);
        shutter.setText("Saving…");
        File f = photoFile(this);
        f.delete();
        helper.takePicture(new ImageCapture.OutputFileOptions.Builder(f).build(), new ImageCapture.OnImageCaptureCallback() {
            public void onImageSaved(ImageCapture.OutputFileResults r) {
                setResult(RESULT_OK);
                finish();
            }

            public void onError(int code, String msg, Throwable cause) {
                shutter.setEnabled(true);
                shutter.setText("Take photo");
                status.setVisibility(View.VISIBLE);
                status.setText("Photo failed, try again (" + msg + ")");
            }
        });
    }
}
