// Serves a downloaded update to Android's package installer, read-only, by a
// temporary grant. Only files named like SecondLook-1.3.apk in the app's own
// updates folder can be opened. License: GPL-3.0-or-later.
package app.secondlook.chess;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import java.io.File;
import java.io.FileNotFoundException;

public class UpdateFiles extends ContentProvider {
    static final String AUTHORITY = "app.secondlook.chess.updates";

    static File dir(android.content.Context c) {
        File d = new File(c.getCacheDir(), "updates");
        d.mkdirs();
        return d;
    }

    static boolean validName(String n) {
        return n != null && n.matches("SecondLook-[0-9][0-9.]{0,15}\\.apk");
    }

    File file(Uri uri) throws FileNotFoundException {
        String n = uri.getLastPathSegment();
        if (!validName(n)) throw new FileNotFoundException("not an update");
        File f = new File(dir(getContext()), n);
        if (!f.isFile()) throw new FileNotFoundException("missing");
        return f;
    }

    @Override public boolean onCreate() { return true; }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!"r".equals(mode)) throw new FileNotFoundException("read only");
        return ParcelFileDescriptor.open(file(uri), ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override public String getType(Uri uri) { return "application/vnd.android.package-archive"; }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] args, String sort) {
        File f;
        try { f = file(uri); } catch (FileNotFoundException e) { return null; }
        MatrixCursor c = new MatrixCursor(new String[] { "_display_name", "_size" });
        c.addRow(new Object[] { f.getName(), f.length() });
        return c;
    }

    @Override public Uri insert(Uri uri, ContentValues v) { return null; }
    @Override public int delete(Uri uri, String s, String[] a) { return 0; }
    @Override public int update(Uri uri, ContentValues v, String s, String[] a) { return 0; }
}
