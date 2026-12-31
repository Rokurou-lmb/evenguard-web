package io.github.rokurou_lmb.evenguard;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Bundle;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

/** Shows the page of the server that runs inside this app. */
public final class MainActivity extends Activity {
    private static final int CHOOSE_FILE = 1;

    private WebView page;
    private ValueCallback<Uri[]> onFileChosen;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        FrameLayout frame = new FrameLayout(this);
        // Keeps the page clear of the system bars, the camera and the keyboard.
        frame.setOnApplyWindowInsetsListener((view, insets) -> {
            Insets bars = insets.getInsets(
                    WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsets.CONSUMED;
        });
        TextView message = new TextView(this);
        message.setText(R.string.starting);
        message.setPadding(48, 48, 48, 48);
        message.setTextIsSelectable(true);
        frame.addView(message);
        setContentView(frame);
        boolean isNight = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
        int darkIcons = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        getWindow().getInsetsController().setSystemBarsAppearance(isNight ? 0 : darkIcons, darkIcons);

        Server.start(this).whenComplete((address, error) -> runOnUiThread(() -> {
            if (isDestroyed()) return;
            if (error != null) {
                message.setText(getString(R.string.failed, error.getMessage()));
                return;
            }
            page = createPage(address);
            frame.removeView(message);
            frame.addView(page);
        }));
    }

    private WebView createPage(String address) {
        Uri home = Uri.parse(address);
        WebView view = new WebView(this);
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        view.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri target = request.getUrl();
                if ("http".equals(target.getScheme()) && home.getAuthority().equals(target.getAuthority())) return false;
                // Links in the notes open in the phone's browser.
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, target).addCategory(Intent.CATEGORY_BROWSABLE));
                } catch (ActivityNotFoundException ignored) {
                    // No app on this phone opens such a link.
                }
                return true;
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // Android can end the page alone to free memory. Opens it again instead of closing the app.
                recreate();
                return true;
            }
        });
        view.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (onFileChosen != null) onFileChosen.onReceiveValue(null);
                onFileChosen = callback;
                Intent choose = new Intent(Intent.ACTION_GET_CONTENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("image/*")
                        .putExtra(Intent.EXTRA_MIME_TYPES, params.getAcceptTypes())
                        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try {
                    startActivityForResult(choose, CHOOSE_FILE);
                    return true;
                } catch (ActivityNotFoundException error) {
                    onFileChosen = null;
                    return false;
                }
            }
        });
        view.loadUrl(address);
        return view;
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != CHOOSE_FILE || onFileChosen == null) return;
        Uri[] files = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                files = new Uri[data.getClipData().getItemCount()];
                for (int i = 0; i < files.length; i++) files[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) {
                files = new Uri[] {data.getData()};
            }
        }
        onFileChosen.onReceiveValue(files);
        onFileChosen = null;
    }

    @Override
    protected void onPause() {
        super.onPause();
        // Keeps the sign-in if Android ends the app in the background.
        CookieManager.getInstance().flush();
    }

    @Override
    protected void onDestroy() {
        if (page != null) page.destroy();
        super.onDestroy();
    }
}
