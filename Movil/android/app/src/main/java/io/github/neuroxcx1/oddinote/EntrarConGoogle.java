package io.github.neuroxcx1.oddinote;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * The bridge between the app (window.odiGoogleMovil, in App/src/google-movil.js)
 * and GoogleLoopback, which does the actual sign-in.
 *
 * The refresh token is stored on this phone, ENCRYPTED with a key from the
 * Android keystore (which never leaves the phone): it is what allows renewing
 * the Drive permission every hour without asking for the account again. On the
 * desktop the same is done with safeStorage.
 */
@CapacitorPlugin(name = "EntrarConGoogle")
public class EntrarConGoogle extends Plugin {

    private static final String ETIQUETA = "OddinoteGoogle";
    // The same permissions the desktop asks for (main.js, GOOGLE_SCOPES).
    private static final String PERMISOS = "openid https://www.googleapis.com/auth/drive.file "
        + "https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile";
    private static final String PREFERENCIAS = "odinote-google";
    private static final String CLAVE_REFRESCO = "refresco";
    private static final String LLAVE = "odinote-google-refresco";
    // An intent:// and not oddinote://: that way the browser knows which app it
    // goes to even if it doesn't know the scheme, and doesn't offer to look for
    // it in the store.
    private static final String VUELTA = "intent://login#Intent;scheme=oddinote;package=" + BuildConfig.APPLICATION_ID + ";end";

    private GoogleLoopback enCurso;
    private PluginCall llamadaEnCurso;

    private GoogleLoopback nuevoFlujo() {
        return new GoogleLoopback(BuildConfig.GOOGLE_CLIENT_ID, BuildConfig.GOOGLE_CLIENT_SECRET, PERMISOS, VUELTA);
    }

    private boolean hayCredenciales() {
        return !BuildConfig.GOOGLE_CLIENT_ID.isEmpty() && !BuildConfig.GOOGLE_CLIENT_SECRET.isEmpty();
    }

    @PluginMethod
    public void entrar(PluginCall call) {
        if (!hayCredenciales()) {
            call.reject("Este APK se compiló sin las credenciales de Google (App/google-oauth.json).", "sin-credenciales");
            return;
        }
        // A second tap while waiting: the old attempt is abandoned.
        synchronized (this) {
            if (enCurso != null) {
                enCurso.cancela();
                if (llamadaEnCurso != null) llamadaEnCurso.reject("Se empezó otro inicio de sesión.", "cancelado");
            }
            enCurso = nuevoFlujo();
            llamadaEnCurso = call;
        }
        final GoogleLoopback flujo = enCurso;
        new Thread(() -> {
            try {
                GoogleLoopback.Tokens t = flujo.entra(this::abreNavegador, 10 * 60 * 1000L, this::traeAlFrente);
                if (t.refreshToken != null) guardaRefresco(t.refreshToken);
                JSObject r = new JSObject();
                r.put("accessToken", t.accessToken);
                r.put("idToken", t.idToken);
                r.put("expiresIn", t.expiresIn);
                r.put("conRefresco", t.refreshToken != null);
                call.resolve(r);
            } catch (GoogleLoopback.Fallo f) {
                Log.w(ETIQUETA, "No se pudo entrar: " + f.codigo + " " + f.getMessage());
                call.reject(f.getMessage(), f.codigo);
            } finally {
                synchronized (this) {
                    if (enCurso == flujo) { enCurso = null; llamadaEnCurso = null; }
                }
            }
        }, "oddinote-google").start();
    }

    // «Cancel» in the app: listening stops and the sign-in call ends with
    // «cancelado», which the app no longer expects.
    @PluginMethod
    public void cancelar(PluginCall call) {
        synchronized (this) {
            if (enCurso != null) enCurso.cancela();
        }
        call.resolve();
    }

    @PluginMethod
    public void renovar(PluginCall call) {
        if (!hayCredenciales()) { call.reject("Sin credenciales.", "sin-credenciales"); return; }
        final String refresco = leeRefresco();
        if (refresco == null) { call.reject("No hay sesión guardada en este teléfono.", "sin-refresco"); return; }
        new Thread(() -> {
            try {
                GoogleLoopback.Tokens t = nuevoFlujo().renueva(refresco);
                JSObject r = new JSObject();
                r.put("accessToken", t.accessToken);
                r.put("idToken", t.idToken);
                r.put("expiresIn", t.expiresIn);
                call.resolve(r);
            } catch (GoogleLoopback.Fallo f) {
                // Revoked, password changed or expired: the token is no longer valid and
                // is thrown away, as on the desktop. A network failure doesn't touch it.
                if (f.codigo.equals("invalid_grant")) borraRefresco();
                call.reject(f.getMessage(), f.codigo);
            }
        }, "oddinote-google-renueva").start();
    }

    @PluginMethod
    public void hayRefresco(PluginCall call) {
        JSObject r = new JSObject();
        r.put("ok", leeRefresco() != null);
        call.resolve(r);
    }

    @PluginMethod
    public void salir(PluginCall call) {
        borraRefresco();
        call.resolve();
    }

    // If the user returns to the app without having finished in the browser
    // (closed the tab, pressed back), the attempt is considered canceled:
    // otherwise the button would stay "waiting for Google" forever. It waits a
    // little because on a successful finish the app is also returned to, and the
    // code may be arriving right then.
    @Override
    protected void handleOnResume() {
        final GoogleLoopback flujo;
        synchronized (this) { flujo = enCurso; }
        if (flujo == null) return;
        new Handler(Looper.getMainLooper()).postDelayed(() -> {
            synchronized (this) {
                if (enCurso == flujo && !flujo.codigoRecibido()) flujo.cancela();
            }
        }, 2500);
    }

    // It is opened from the main thread, which is where Android wants screens
    // to be launched, and we wait to find out whether it worked.
    private void abreNavegador(String url) throws Exception {
        final Exception[] fallo = { null };
        final java.util.concurrent.CountDownLatch hecho = new java.util.concurrent.CountDownLatch(1);
        new Handler(Looper.getMainLooper()).post(() -> {
            try {
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                i.addCategory(Intent.CATEGORY_BROWSABLE);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i);
            } catch (Exception e) {
                fallo[0] = e;
            } finally {
                hecho.countDown();
            }
        });
        if (!hecho.await(5, java.util.concurrent.TimeUnit.SECONDS)) throw new Exception("el teléfono no contestó");
        if (fallo[0] != null) throw fallo[0];
    }

    // Bring the app back to the front by itself as soon as the browser brings
    // the code. If Android doesn't allow it (it doesn't always allow an app in
    // the background), there remains the «Volver a Oddinote» button on the
    // browser's page.
    private void traeAlFrente() {
        new Handler(Looper.getMainLooper()).post(() -> {
            try {
                Intent i = new Intent(getContext(), MainActivity.class);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                getContext().startActivity(i);
            } catch (Exception e) {
                Log.i(ETIQUETA, "Android no dejó volver delante sola: " + e.getMessage());
            }
        });
    }

    // ── The refresh token, encrypted ──

    private SharedPreferences preferencias() {
        return getContext().getSharedPreferences(PREFERENCIAS, Context.MODE_PRIVATE);
    }

    private SecretKey llave() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(LLAVE)) return ((KeyStore.SecretKeyEntry) ks.getEntry(LLAVE, null)).getSecretKey();
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(LLAVE, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .build());
        return g.generateKey();
    }

    private void guardaRefresco(String token) {
        try {
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, llave());
            byte[] cifrado = c.doFinal(token.getBytes(StandardCharsets.UTF_8));
            String guardado = Base64.encodeToString(c.getIV(), Base64.NO_WRAP) + ":" + Base64.encodeToString(cifrado, Base64.NO_WRAP);
            preferencias().edit().putString(CLAVE_REFRESCO, guardado).apply();
        } catch (Exception e) {
            // Without encryption it isn't stored in plain text: better to ask for the
            // account again than to leave the Drive key written in a file.
            Log.w(ETIQUETA, "No se pudo guardar el token de refresco: " + e.getMessage());
        }
    }

    private String leeRefresco() {
        String guardado = preferencias().getString(CLAVE_REFRESCO, null);
        if (guardado == null) return null;
        try {
            String[] partes = guardado.split(":");
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, llave(), new GCMParameterSpec(128, Base64.decode(partes[0], Base64.NO_WRAP)));
            return new String(c.doFinal(Base64.decode(partes[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
        } catch (Exception e) {
            Log.w(ETIQUETA, "El token de refresco guardado no se puede leer: " + e.getMessage());
            borraRefresco();
            return null;
        }
    }

    private void borraRefresco() {
        preferencias().edit().remove(CLAVE_REFRESCO).apply();
    }
}
