// Compile-time stand-in for the framework annotation (API 17), which the
// Maven Central android.jar (API 16) lacks. It is never packaged in the APK.
package android.webkit;
import java.lang.annotation.*;
@Retention(RetentionPolicy.RUNTIME) @Target(ElementType.METHOD)
public @interface JavascriptInterface {}
