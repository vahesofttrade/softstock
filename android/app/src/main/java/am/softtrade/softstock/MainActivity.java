package am.softtrade.softstock;

import android.annotation.SuppressLint;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.MimeTypeMap;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AlertDialog;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.FileProvider;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * SoftStock для Android: открывает сайт SoftStock (Netlify) во встроенном браузере.
 * Умеет: вход и сессию, загрузку фото/PDF (камера или файлы), сохранение Word/PDF/Excel,
 * кнопку «Назад», экран «нет связи».
 */
public class MainActivity extends AppCompatActivity {

    private static final String START_URL = BuildConfig.START_URL;
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private Uri cameraUri;
    private ActivityResultLauncher<Intent> pickLauncher;

    // перехват скачивания blob:/data: ссылок (Word-доверенности, отчёты) — WebView сам их не сохраняет
    private static final String DOWNLOAD_HOOK =
        "(function(){if(window.__ssApp)return;window.__ssApp=1;" +
        "function send(h,n){fetch(h).then(function(r){return r.blob()}).then(function(b){" +
        "var f=new FileReader();f.onload=function(){var s=String(f.result);" +
        "SoftStockAndroid.saveBase64(s.slice(s.indexOf(',')+1),n||'file',b.type||'application/octet-stream')};" +
        "f.readAsDataURL(b)}).catch(function(e){alert('Не удалось сохранить файл: '+e)})}" +
        "var c=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){" +
        "var h=this.href||'';if(h.indexOf('blob:')===0||h.indexOf('data:')===0){send(h,this.getAttribute('download')||'');return}" +
        "return c.call(this)};" +
        "document.addEventListener('click',function(e){var a=e.target&&e.target.closest&&e.target.closest('a[href]');" +
        "if(!a)return;var h=a.href||'';if(h.indexOf('blob:')===0||h.indexOf('data:')===0){e.preventDefault();" +
        "send(h,a.getAttribute('download')||'')}},true);})();";

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        s.setAllowFileAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setUserAgentString(s.getUserAgentString() + " SoftStockApp/" + BuildConfig.VERSION_NAME);

        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);

        web.addJavascriptInterface(new Bridge(), "SoftStockAndroid");

        pickLauncher = registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), r -> {
            if (fileCallback == null) return;
            Uri[] result = null;
            Intent data = r.getData();
            if (r.getResultCode() == RESULT_OK) {
                if (data != null && data.getClipData() != null) {
                    int n = data.getClipData().getItemCount();
                    result = new Uri[n];
                    for (int i = 0; i < n; i++) result[i] = data.getClipData().getItemAt(i).getUri();
                } else if (data != null && data.getData() != null) {
                    result = new Uri[]{data.getData()};
                } else if (cameraUri != null) {
                    result = new Uri[]{cameraUri};      // снимок с камеры
                }
            }
            fileCallback.onReceiveValue(result);
            fileCallback = null;
            cameraUri = null;
        });

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (isInApp(u)) return false;
                openExternal(u);
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                view.evaluateJavascript(DOWNLOAD_HOOK, null);
                CookieManager.getInstance().flush();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                if (req.isForMainFrame()) showOffline();
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                try {
                    pickLauncher.launch(buildChooser(params));
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    Toast.makeText(MainActivity.this, "Нет приложения для выбора файла", Toast.LENGTH_LONG).show();
                    return false;
                }
                return true;
            }
        });

        // обычные (не blob) скачивания — через системный загрузчик
        web.setDownloadListener((url, ua, disposition, mime, length) -> {
            if (url.startsWith("blob:") || url.startsWith("data:")) return; // их ловит DOWNLOAD_HOOK
            try {
                String name = URLUtil.guessFileName(url, disposition, mime);
                DownloadManager.Request rq = new DownloadManager.Request(Uri.parse(url));
                rq.addRequestHeader("Cookie", CookieManager.getInstance().getCookie(url));
                rq.addRequestHeader("User-Agent", ua);
                rq.setMimeType(mime);
                rq.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                rq.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "SoftStock/" + name);
                ((DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE)).enqueue(rq);
                Toast.makeText(this, "Скачивается: " + name, Toast.LENGTH_SHORT).show();
            } catch (Exception e) {
                openExternal(Uri.parse(url));
            }
        });

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (web.canGoBack()) web.goBack();
                else finish();
            }
        });

        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl(START_URL);
    }

    private boolean isInApp(Uri u) {
        String scheme = u.getScheme();
        if (scheme == null || !(scheme.equals("https") || scheme.equals("http"))) return false;
        String host = u.getHost() == null ? "" : u.getHost();
        String start = Uri.parse(START_URL).getHost();
        return host.equals(start) || host.endsWith(".supabase.co");
    }

    private void openExternal(Uri u) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u));
        } catch (Exception e) {
            Toast.makeText(this, "Не удалось открыть ссылку", Toast.LENGTH_SHORT).show();
        }
    }

    private void showOffline() {
        String html = "<html><head><meta name='viewport' content='width=device-width,initial-scale=1'></head>" +
            "<body style='font-family:sans-serif;text-align:center;padding:60px 24px;color:#1d2433'>" +
            "<div style='font-size:48px'>📶</div><h2>Нет связи с сервером</h2>" +
            "<p style='color:#6b7385'>Проверьте интернет и попробуйте снова.</p>" +
            "<a href='" + START_URL + "' style='display:inline-block;margin-top:12px;padding:12px 28px;background:#0F6E56;" +
            "color:#fff;border-radius:8px;text-decoration:none;font-size:16px'>Повторить</a></body></html>";
        web.loadDataWithBaseURL(START_URL, html, "text/html", "utf-8", START_URL);
    }

    /** Окно выбора: файлы нужных типов + камера (если подходят картинки). */
    private Intent buildChooser(WebChromeClient.FileChooserParams params) {
        Set<String> mimes = new LinkedHashSet<>();
        boolean any = false;
        for (String a : params.getAcceptTypes()) {
            if (a == null) continue;
            for (String t : a.split(",")) {
                t = t.trim().toLowerCase();
                if (t.isEmpty()) continue;
                if (t.startsWith(".")) {
                    String m = MimeTypeMap.getSingleton().getMimeTypeFromExtension(t.substring(1));
                    if (m != null) mimes.add(m); else any = true;
                } else mimes.add(t);
            }
        }
        if (mimes.isEmpty()) any = true;

        Intent get = new Intent(Intent.ACTION_GET_CONTENT);
        get.addCategory(Intent.CATEGORY_OPENABLE);
        get.setType("*/*");
        if (!any) get.putExtra(Intent.EXTRA_MIME_TYPES, mimes.toArray(new String[0]));
        if (params.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE)
            get.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);

        boolean images = any;
        for (String m : mimes) if (m.startsWith("image/")) images = true;

        List<Intent> extra = new ArrayList<>();
        if (images) {
            try {
                File dir = new File(getCacheDir(), "camera");
                if (!dir.exists()) dir.mkdirs();
                File photo = new File(dir, "photo_" + System.currentTimeMillis() + ".jpg");
                cameraUri = FileProvider.getUriForFile(this, getPackageName() + ".files", photo);
                Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                cam.putExtra(MediaStore.EXTRA_OUTPUT, cameraUri);
                cam.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                if (cam.resolveActivity(getPackageManager()) != null) extra.add(cam);
                else cameraUri = null;
            } catch (Exception e) {
                cameraUri = null;
            }
        }
        Intent chooser = Intent.createChooser(get, images ? "Фото или файл" : "Выберите файл");
        if (!extra.isEmpty()) chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, extra.toArray(new Intent[0]));
        return chooser;
    }

    /** Мост для сайта: сохранение файлов, созданных в браузере (blob). */
    private class Bridge {
        @JavascriptInterface
        public void saveBase64(String b64, String name, String mime) {
            runOnUiThread(() -> {
                try {
                    byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
                    String fileName = (name == null || name.isEmpty()) ? "file" : name.replaceAll("[\\\\/:*?\"<>|]", "_");
                    Uri uri;
                    String where;
                    if (Build.VERSION.SDK_INT >= 29) {
                        ContentValues v = new ContentValues();
                        v.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
                        v.put(MediaStore.Downloads.MIME_TYPE, mime);
                        v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/SoftStock");
                        uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                        if (uri == null) throw new Exception("нет доступа к «Загрузкам»");
                        try (OutputStream os = getContentResolver().openOutputStream(uri)) { os.write(bytes); }
                        where = "Загрузки/SoftStock";
                    } else {
                        File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                        File f = new File(dir, fileName);
                        try (FileOutputStream os = new FileOutputStream(f)) { os.write(bytes); }
                        uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", f);
                        where = "папку приложения";
                    }
                    final Uri openUri = uri;
                    new AlertDialog.Builder(MainActivity.this)
                        .setTitle("Файл сохранён")
                        .setMessage(fileName + "\n\nСохранён в " + where + ".")
                        .setPositiveButton("Открыть", (d, w) -> {
                            Intent i = new Intent(Intent.ACTION_VIEW);
                            i.setDataAndType(openUri, mime);
                            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                            try { startActivity(i); }
                            catch (ActivityNotFoundException e) {
                                Toast.makeText(MainActivity.this, "Нет приложения, чтобы открыть этот файл (нужен Word или WPS Office)", Toast.LENGTH_LONG).show();
                            }
                        })
                        .setNegativeButton("ОК", null)
                        .show();
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "Не удалось сохранить: " + e.getMessage(), Toast.LENGTH_LONG).show();
                }
            });
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }
}
