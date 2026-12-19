package io.github.neuroxcx1.oddinote;

import android.os.Bundle;
import android.util.TypedValue;
import android.view.View;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.BridgeActivity;

/**
 * Move the app away from the status bar and the navigation bar.
 *
 * Capacitor draws the app edge to edge: the window starts at pixel zero of the
 * screen, so Oddinote's top bar ended up UNDER the clock and the battery. It
 * could be seen, but when touched the touch was taken by the system: it was
 * impossible to hit the buttons at the top.
 *
 * I first tried it from CSS, with env(safe-area-inset-top), and it doesn't
 * work: on Android that measures the screen NOTCH, not the status bar, and on
 * this phone it is zero. Lowering targetSdk to 34 doesn't work either — tested:
 * the window still starts at zero, because whoever places it like that is
 * Capacitor and not the system. Measured with the app open: screenY = 0,
 * Oddinote's bar at y = 0 and its buttons between y = 5 and y = 43.
 *
 * So it is solved where it can be: the system is asked how much its bars
 * take up and the content is moved aside by that amount. Being a measurement
 * from the phone itself, it holds equally on one with a notch, one with
 * on-screen buttons and in landscape, with no hand-written numbers anywhere.
 */
public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Sign in with Google in the phone's browser (EntrarConGoogle.java).
        // The app's own plugins are registered BEFORE creating the bridge.
        registerPlugin(EntrarConGoogle.class);
        super.onCreate(savedInstanceState);

        View contenido = findViewById(android.R.id.content);
        if (contenido == null) return;

        // The strip left when moving the content aside shows the window's
        // background. It is painted with the theme's background color so it
        // follows light and dark mode instead of showing a black rectangle.
        TypedValue color = new TypedValue();
        if (getTheme().resolveAttribute(android.R.attr.colorBackground, color, true)) {
            contenido.setBackgroundColor(color.data);
        }

        ViewCompat.setOnApplyWindowInsetsListener(contenido, (vista, insets) -> {
            // systemBars = the status and navigation ones. The notch goes separately
            // and also counts: in landscape it is the one that eats the side.
            Insets barras = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            vista.setPadding(barras.left, barras.top, barras.right, barras.bottom);

            // And they are MARKED AS CONSUMED. Otherwise the page receives them again
            // and subtracts them again on its own with env(safe-area-inset-*):
            // the measure would be applied twice and leave a gap of double the
            // height. Measured: the search bar went to y=104 instead of y=57.
            //
            // The CSS rules with env(...) stay as they are, since there they
            // don't get in the way: in the browser and on an iPhone nobody is
            // moving anything aside below, and they are the ones doing the work.
            return WindowInsetsCompat.CONSUMED;
        });
    }
}
