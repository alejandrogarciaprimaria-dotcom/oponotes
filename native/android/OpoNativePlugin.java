package app.oponotes.notas;

// Funciones nativas de Oponotes (solo en el APK):
//  - recognize: escritura a mano -> texto con ML Kit Digital Ink (gratis y sin conexión;
//    la primera vez descarga el idioma, unos 20 MB).
//  - driveToken: permiso para guardar copias en Google Drive (solo los archivos de Oponotes).

import android.app.Activity;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.Scope;
import com.google.mlkit.common.model.DownloadConditions;
import com.google.mlkit.common.model.RemoteModelManager;
import com.google.mlkit.vision.digitalink.DigitalInkRecognition;
import com.google.mlkit.vision.digitalink.DigitalInkRecognitionModel;
import com.google.mlkit.vision.digitalink.DigitalInkRecognitionModelIdentifier;
import com.google.mlkit.vision.digitalink.DigitalInkRecognizer;
import com.google.mlkit.vision.digitalink.DigitalInkRecognizerOptions;
import com.google.mlkit.vision.digitalink.Ink;
import com.google.mlkit.vision.digitalink.RecognitionCandidate;
import java.util.Collections;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "OpoNative")
public class OpoNativePlugin extends Plugin {
    private static final String DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
    private ActivityResultLauncher<IntentSenderRequest> authLauncher;
    private PluginCall pendingAuth;

    @Override
    public void load() {
        authLauncher = getActivity().registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), result -> {
            PluginCall call = pendingAuth;
            pendingAuth = null;
            if (call == null) return;
            if (result.getResultCode() != Activity.RESULT_OK) {
                call.reject("cancelado");
                return;
            }
            try {
                AuthorizationResult r = Identity.getAuthorizationClient(getActivity()).getAuthorizationResultFromIntent(result.getData());
                resolveToken(call, r);
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()));
            }
        });
    }

    // ---------- Escritura a texto ----------

    private DigitalInkRecognitionModel model(String lang) throws Exception {
        DigitalInkRecognitionModelIdentifier id = DigitalInkRecognitionModelIdentifier.fromLanguageTag(lang);
        if (id == null) throw new Exception("idioma no disponible: " + lang);
        return DigitalInkRecognitionModel.builder(id).build();
    }

    private void withModel(PluginCall call, String lang, java.util.function.Consumer<DigitalInkRecognitionModel> then) {
        final DigitalInkRecognitionModel m;
        try {
            m = model(lang);
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
            return;
        }
        RemoteModelManager mm = RemoteModelManager.getInstance();
        mm.isModelDownloaded(m)
            .addOnSuccessListener(ok -> {
                if (ok) then.accept(m);
                else mm.download(m, new DownloadConditions.Builder().build())
                    .addOnSuccessListener(v -> then.accept(m))
                    .addOnFailureListener(e -> call.reject("model download failed: " + e.getMessage()));
            })
            .addOnFailureListener(e -> call.reject(String.valueOf(e.getMessage())));
    }

    @PluginMethod
    public void downloadModel(PluginCall call) {
        withModel(call, call.getString("lang", "es"), m -> {
            JSObject o = new JSObject();
            o.put("ok", true);
            call.resolve(o);
        });
    }

    @PluginMethod
    public void recognize(PluginCall call) {
        final JSArray strokes = call.getArray("strokes");
        if (strokes == null) {
            call.reject("sin trazos");
            return;
        }
        withModel(call, call.getString("lang", "es"), m -> {
            Ink ink;
            try {
                Ink.Builder ib = Ink.builder();
                for (int i = 0; i < strokes.length(); i++) {
                    JSONObject s = strokes.getJSONObject(i);
                    JSONArray x = s.getJSONArray("x"), y = s.getJSONArray("y"), t = s.getJSONArray("t");
                    Ink.Stroke.Builder sb = Ink.Stroke.builder();
                    for (int j = 0; j < x.length(); j++) sb.addPoint(Ink.Point.create((float) x.getDouble(j), (float) y.getDouble(j), t.getLong(j)));
                    ib.addStroke(sb.build());
                }
                ink = ib.build();
            } catch (Exception e) {
                call.reject("datos no válidos: " + e.getMessage());
                return;
            }
            DigitalInkRecognizer rec = DigitalInkRecognition.getClient(DigitalInkRecognizerOptions.builder(m).build());
            rec.recognize(ink)
                .addOnSuccessListener(r -> {
                    List<RecognitionCandidate> c = r.getCandidates();
                    JSObject o = new JSObject();
                    o.put("text", c.isEmpty() ? "" : c.get(0).getText());
                    JSArray all = new JSArray();
                    for (RecognitionCandidate rc : c) all.put(rc.getText());
                    o.put("candidates", all);
                    call.resolve(o);
                    rec.close();
                })
                .addOnFailureListener(e -> {
                    call.reject(String.valueOf(e.getMessage()));
                    rec.close();
                });
        });
    }

    // ---------- Google Drive ----------

    @PluginMethod
    public void driveToken(PluginCall call) {
        boolean interactive = Boolean.TRUE.equals(call.getBoolean("interactive", true));
        AuthorizationRequest req = AuthorizationRequest.builder()
            .setRequestedScopes(Collections.singletonList(new Scope(DRIVE_SCOPE)))
            .build();
        Identity.getAuthorizationClient(getActivity()).authorize(req)
            .addOnSuccessListener(r -> {
                if (r.hasResolution()) {
                    if (!interactive || r.getPendingIntent() == null) {
                        call.reject("needs-consent");
                        return;
                    }
                    pendingAuth = call;
                    try {
                        authLauncher.launch(new IntentSenderRequest.Builder(r.getPendingIntent().getIntentSender()).build());
                    } catch (Exception e) {
                        pendingAuth = null;
                        call.reject(String.valueOf(e.getMessage()));
                    }
                } else resolveToken(call, r);
            })
            .addOnFailureListener(e -> call.reject(String.valueOf(e.getMessage())));
    }

    private void resolveToken(PluginCall call, AuthorizationResult r) {
        String tok = r.getAccessToken();
        if (tok == null) {
            call.reject("sin permiso");
            return;
        }
        JSObject o = new JSObject();
        o.put("token", tok);
        call.resolve(o);
    }

    @PluginMethod
    public void driveSignOut(PluginCall call) {
        call.resolve();
    }
}
