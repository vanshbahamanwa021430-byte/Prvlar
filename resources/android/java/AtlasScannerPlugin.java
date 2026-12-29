package com.knowledgeatlas.app;

import android.app.Activity;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.tasks.Task;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.common.model.DownloadConditions;
import com.google.mlkit.common.model.RemoteModelManager;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.digitalink.DigitalInkRecognition;
import com.google.mlkit.vision.digitalink.DigitalInkRecognitionModel;
import com.google.mlkit.vision.digitalink.DigitalInkRecognitionModelIdentifier;
import com.google.mlkit.vision.digitalink.DigitalInkRecognizer;
import com.google.mlkit.vision.digitalink.DigitalInkRecognizerOptions;
import com.google.mlkit.vision.digitalink.Ink;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanner;
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Play-Store-safe document scanner and digital-ink handwriting OCR plugin powered by ML Kit.
 * - scanDocument: launches Google Play Services ML Kit Document Scanner (camera + gallery import),
 *   returns JPEG pages, multi-page PDF bytes, and per-page OCR text.
 * - recognizeInk: runs on-device ML Kit Digital Ink Recognition (en-US) on stroke [x, y, t] points.
 */
@CapacitorPlugin(name = "AtlasScanner")
public class AtlasScannerPlugin extends Plugin {
    private ActivityResultLauncher<IntentSenderRequest> scannerLauncher;
    private PluginCall pendingScan;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    @Override
    public void load() {
        scannerLauncher = getActivity().registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(),
            this::onScanResult
        );
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        executor.shutdownNow();
    }

    private void rejectStalePending() {
        if (pendingScan != null) {
            PluginCall stale = pendingScan;
            pendingScan = null;
            stale.reject("Superseded by a new scan request", "CANCELLED");
        }
    }

    @PluginMethod
    public void scanDocument(PluginCall call) {
        // Cap at 12 pages while pages/PDF return as base64 in one JSObject to avoid OOM/bridge overflow
        // (future follow-up can stream scanned files via content/file URIs).
        GmsDocumentScannerOptions options = new GmsDocumentScannerOptions.Builder()
            .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
            .setGalleryImportAllowed(true)
            .setPageLimit(12)
            .setResultFormats(
                GmsDocumentScannerOptions.RESULT_FORMAT_JPEG,
                GmsDocumentScannerOptions.RESULT_FORMAT_PDF
            )
            .build();

        GmsDocumentScanner scanner = GmsDocumentScanning.getClient(options);
        rejectStalePending();
        pendingScan = call;

        scanner.getStartScanIntent(getActivity())
            .addOnSuccessListener(intentSender -> {
                try {
                    scannerLauncher.launch(new IntentSenderRequest.Builder(intentSender).build());
                } catch (Exception e) {
                    if (pendingScan == call) pendingScan = null;
                    call.reject("Could not launch document scanner: " + e.getMessage(), "FAILED");
                }
            })
            .addOnFailureListener(e -> {
                if (pendingScan == call) pendingScan = null;
                call.reject("Document scanner unavailable: " + e.getMessage(), "UNAVAILABLE");
            });
    }

    private void onScanResult(ActivityResult r) {
        PluginCall call = pendingScan;
        pendingScan = null;
        if (call == null) return;
        if (r.getResultCode() != Activity.RESULT_OK || r.getData() == null) {
            call.reject("Document scan was cancelled", "CANCELLED");
            return;
        }

        GmsDocumentScanningResult result = GmsDocumentScanningResult.fromActivityResultIntent(r.getData());
        if (result == null) {
            call.reject("No scan result returned", "FAILED");
            return;
        }

        executor.execute(() -> {
            TextRecognizer recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
            try {
                JSArray pagesArr = new JSArray();
                List<String> allOcr = new ArrayList<>();
                List<GmsDocumentScanningResult.Page> pages = result.getPages();

                if (pages != null) {
                    for (GmsDocumentScanningResult.Page page : pages) {
                        Uri uri = page.getImageUri();
                        if (uri == null) continue;
                        byte[] bytes = readUriBytes(uri);
                        BitmapFactory.Options bounds = new BitmapFactory.Options();
                        bounds.inJustDecodeBounds = true;
                        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);

                        String ocrText = "";
                        try {
                            InputImage img = InputImage.fromFilePath(getContext(), uri);
                            Task<Text> task = recognizer.process(img);
                            Text textResult = Tasks.await(task);
                            if (textResult != null && textResult.getText() != null) {
                                ocrText = textResult.getText().trim();
                            }
                        } catch (Exception ignored) { }

                        if (!ocrText.isEmpty()) allOcr.add(ocrText);

                        JSObject pageObj = new JSObject();
                        pageObj.put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP));
                        pageObj.put("width", bounds.outWidth > 0 ? bounds.outWidth : 600);
                        pageObj.put("height", bounds.outHeight > 0 ? bounds.outHeight : 800);
                        pageObj.put("ocrText", ocrText);
                        pagesArr.put(pageObj);
                    }
                }

                String pdfBase64 = "";
                GmsDocumentScanningResult.Pdf pdf = result.getPdf();
                if (pdf != null && pdf.getUri() != null) {
                    byte[] pdfBytes = readUriBytes(pdf.getUri());
                    pdfBase64 = Base64.encodeToString(pdfBytes, Base64.NO_WRAP);
                }

                JSObject out = new JSObject();
                out.put("pages", pagesArr);
                out.put("pdfBase64", pdfBase64);
                out.put("ocrText", String.join("\n\n", allOcr));
                call.resolve(out);
            } catch (Exception e) {
                call.reject("Failed to process scanned document: " + e.getMessage(), "FAILED");
            } finally {
                recognizer.close();
            }
        });
    }

    private byte[] readUriBytes(Uri uri) throws Exception {
        try (InputStream is = getContext().getContentResolver().openInputStream(uri);
             ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            if (is == null) return new byte[0];
            byte[] buf = new byte[8192];
            int n;
            while ((n = is.read(buf)) != -1) bos.write(buf, 0, n);
            return bos.toByteArray();
        }
    }

    @PluginMethod
    public void recognizeInk(PluginCall call) {
        JSArray strokesArr = call.getArray("strokes");
        if (strokesArr == null || strokesArr.length() == 0) {
            JSObject empty = new JSObject();
            empty.put("text", "");
            call.resolve(empty);
            return;
        }

        Ink.Builder inkBuilder = Ink.builder();
        try {
            for (int i = 0; i < strokesArr.length(); i++) {
                JSONObject sObj = strokesArr.getJSONObject(i);
                JSONArray pts = sObj.optJSONArray("points");
                if (pts == null || pts.length() == 0) continue;
                Ink.Stroke.Builder strokeBuilder = Ink.Stroke.builder();
                for (int j = 0; j < pts.length(); j++) {
                    JSONArray p = pts.getJSONArray(j);
                    float x = (float) p.optDouble(0, 0);
                    float y = (float) p.optDouble(1, 0);
                    long t = p.length() >= 3 ? p.optLong(2, j * 12L) : j * 12L;
                    strokeBuilder.addPoint(Ink.Point.create(x, y, t));
                }
                inkBuilder.addStroke(strokeBuilder.build());
            }
        } catch (Exception e) {
            call.reject("Invalid strokes payload: " + e.getMessage(), "INVALID_INPUT");
            return;
        }

        Ink ink = inkBuilder.build();
        DigitalInkRecognitionModelIdentifier modelId;
        try {
            modelId = DigitalInkRecognitionModelIdentifier.fromLanguageTag("en-US");
        } catch (Exception e) {
            call.reject("Unsupported ink model language: " + e.getMessage(), "UNAVAILABLE");
            return;
        }
        if (modelId == null) {
            call.reject("Digital ink model not found for en-US", "UNAVAILABLE");
            return;
        }

        DigitalInkRecognitionModel model = DigitalInkRecognitionModel.builder(modelId).build();
        RemoteModelManager modelManager = RemoteModelManager.getInstance();

        modelManager.isModelDownloaded(model)
            .addOnSuccessListener(downloaded -> {
                if (Boolean.TRUE.equals(downloaded)) {
                    runInkRecognition(call, model, ink);
                } else {
                    DownloadConditions conditions = new DownloadConditions.Builder().build();
                    modelManager.download(model, conditions)
                        .addOnSuccessListener(unused -> runInkRecognition(call, model, ink))
                        .addOnFailureListener(e -> call.reject("Failed to download handwriting model: " + e.getMessage(), "MODEL_DOWNLOAD_FAILED"));
                }
            })
            .addOnFailureListener(e -> call.reject("Could not check handwriting model: " + e.getMessage(), "FAILED"));
    }

    private void runInkRecognition(PluginCall call, DigitalInkRecognitionModel model, Ink ink) {
        DigitalInkRecognizer recognizer = DigitalInkRecognition.getClient(
            DigitalInkRecognizerOptions.builder(model).build()
        );
        recognizer.recognize(ink)
            .addOnSuccessListener(result -> {
                String text = "";
                if (result != null && result.getCandidates() != null && !result.getCandidates().isEmpty()) {
                    text = result.getCandidates().get(0).getText();
                }
                JSObject out = new JSObject();
                out.put("text", text != null ? text.trim() : "");
                call.resolve(out);
                recognizer.close();
            })
            .addOnFailureListener(e -> {
                call.reject("Handwriting recognition failed: " + e.getMessage(), "FAILED");
                recognizer.close();
            });
    }
}
