#!/usr/bin/env python3
"""Second Look: build an Android APK without the Android SDK.

Writes the binary AndroidManifest.xml and resources.arsc by hand, then zips
them with classes.dex, the launcher icons and the web app (as assets/www/).
Signing is done afterwards with the JDK's jarsigner (APK signature v1).
License: GPL-3.0-or-later.

usage: apkbuild.py <classes.dex> <web dir> <res dir> <out unsigned apk>
"""
import os
import struct
import sys
import zipfile

ANDROID_NS = 'http://schemas.android.com/apk/res/android'
# Framework attribute ids (android.R.attr), checked against android.jar.
ATTR = {
    'theme': 0x01010000, 'label': 0x01010001, 'icon': 0x01010002, 'name': 0x01010003,
    'exported': 0x01010010, 'authorities': 0x01010018, 'grantUriPermissions': 0x0101001b, 'mimeType': 0x01010026, 'launchMode': 0x0101001d,
    'configChanges': 0x0101001f, 'drawable': 0x01010199, 'minSdkVersion': 0x0101020c,
    'versionCode': 0x0101021b, 'versionName': 0x0101021c, 'windowSoftInputMode': 0x0101022b,
    'targetSdkVersion': 0x01010270, 'allowBackup': 0x01010280, 'hardwareAccelerated': 0x010102d3,
}
T_REF, T_STRING, T_INT_DEC, T_INT_HEX, T_BOOL = 0x01, 0x03, 0x10, 0x11, 0x12

PACKAGE = 'app.secondlook.chess'
MIPMAP = 0x7f010000  # type id 1 = mipmap
IC_LAUNCHER, IC_FG, IC_BG = MIPMAP, MIPMAP + 1, MIPMAP + 2
THEME_DEVICE_DEFAULT_NOACTIONBAR = 0x01030129 + 0  # replaced below after check


def pad4(b):
    return b + b'\0' * ((4 - len(b) % 4) % 4)


def string_pool(strings, utf8=False):
    """RES_STRING_POOL_TYPE chunk (UTF-16 strings)."""
    offsets, data = [], b''
    for s in strings:
        offsets.append(len(data))
        if utf8:
            e = s.encode('utf-8')
            n = len(s)
            enc = (bytes([n]) if n < 0x80 else bytes([0x80 | (n >> 8), n & 0xff]))
            enc += (bytes([len(e)]) if len(e) < 0x80 else bytes([0x80 | (len(e) >> 8), len(e) & 0xff]))
            data += enc + e + b'\0'
        else:
            u = s.encode('utf-16-le')
            data += struct.pack('<H', len(s)) + u + b'\0\0'
    data = pad4(data)
    header_size = 28
    strings_start = header_size + 4 * len(strings)
    size = strings_start + len(data)
    flags = 0x100 if utf8 else 0
    out = struct.pack('<HHIIIIII', 0x0001, header_size, size, len(strings), 0, flags, strings_start, 0)
    out += b''.join(struct.pack('<I', o) for o in offsets) + data
    return out


class Xml:
    """Tiny binary-XML (AXML) writer."""

    def __init__(self):
        self.attr_names = []   # attribute names with resource ids, in pool order
        self.other = []        # every other string
        self.events = []

    def s(self, v):
        if v in self.attr_names:
            return self.attr_names.index(v)
        if v not in self.other:
            self.other.append(v)
        return len(self.attr_names) + self.other.index(v)

    def start(self, name, attrs=()):
        # attrs: (name, type, value) with android namespace when name in ATTR, else no namespace
        for a in attrs:
            if a[0] in ATTR and a[0] not in self.attr_names:
                self.attr_names.append(a[0])
        self.events.append(('start', name, attrs))

    def end(self, name):
        self.events.append(('end', name))

    def build(self):
        # resource-id attribute names first, sorted by id, so the resource map lines up
        self.attr_names.sort(key=lambda n: ATTR[n])
        ns_prefix, ns_uri = 'android', ANDROID_NS
        # make sure all strings are registered before writing the pool
        self.s(ns_prefix); self.s(ns_uri)
        for ev in self.events:
            self.s(ev[1])
            if ev[0] == 'start':
                for (n, t, v) in ev[2]:
                    self.s(n)
                    if t == T_STRING:
                        self.s(v)
        pool = string_pool(self.attr_names + self.other)
        resmap = struct.pack('<HHI', 0x0180, 8, 8 + 4 * len(self.attr_names)) + b''.join(
            struct.pack('<I', ATTR[n]) for n in self.attr_names)
        body = struct.pack('<HHIIIII', 0x0100, 16, 24, 1, 0xffffffff, self.s(ns_prefix), self.s(ns_uri))
        line = 1
        for ev in self.events:
            line += 1
            if ev[0] == 'start':
                _, name, attrs = ev
                with_id = sorted([a for a in attrs if a[0] in ATTR], key=lambda a: ATTR[a[0]])
                without = [a for a in attrs if a[0] not in ATTR]
                ordered = with_id + without
                ab = b''
                for (n, t, v) in ordered:
                    ns = self.s(ns_uri) if n in ATTR else 0xffffffff
                    raw = self.s(v) if t == T_STRING else 0xffffffff
                    data = self.s(v) if t == T_STRING else (v & 0xffffffff)
                    ab += struct.pack('<IIIHBBI', ns, self.s(n), raw, 8, 0, t, data)
                size = 16 + 20 + len(ab)
                body += struct.pack('<HHIII', 0x0102, 16, size, line, 0xffffffff)
                body += struct.pack('<IIHHHHHH', 0xffffffff, self.s(name), 20, 20, len(ordered), 0, 0, 0) + ab
            else:
                body += struct.pack('<HHIIIII', 0x0103, 16, 24, line, 0xffffffff, 0xffffffff, self.s(ev[1]))
        body += struct.pack('<HHIIIII', 0x0101, 16, 24, line + 1, 0xffffffff, self.s(ns_prefix), self.s(ns_uri))
        # pool must be rebuilt in case strings were added while writing the body
        pool = string_pool(self.attr_names + self.other)
        content = pool + resmap + body
        return struct.pack('<HHI', 0x0003, 8, 8 + len(content)) + content


VERSION_CODE = int(os.environ.get('VERSION_CODE', '1'))
VERSION_NAME = os.environ.get('VERSION', '1.0')


def manifest(theme_id):
    x = Xml()
    x.start('manifest', [('versionCode', T_INT_DEC, VERSION_CODE), ('versionName', T_STRING, VERSION_NAME), ('package', T_STRING, PACKAGE)])
    x.start('uses-sdk', [('minSdkVersion', T_INT_DEC, 24), ('targetSdkVersion', T_INT_DEC, 29)])
    x.end('uses-sdk')
    x.start('uses-permission', [('name', T_STRING, 'android.permission.INTERNET')])
    x.end('uses-permission')
    x.start('uses-permission', [('name', T_STRING, 'android.permission.VIBRATE')])
    x.end('uses-permission')
    # Lets the in-app updater hand a downloaded update to Android's installer (the user still confirms).
    x.start('uses-permission', [('name', T_STRING, 'android.permission.REQUEST_INSTALL_PACKAGES')])
    x.end('uses-permission')
    # Background update check: restart its timer after a reboot, and notify about new versions.
    x.start('uses-permission', [('name', T_STRING, 'android.permission.RECEIVE_BOOT_COMPLETED')])
    x.end('uses-permission')
    x.start('uses-permission', [('name', T_STRING, 'android.permission.POST_NOTIFICATIONS')])
    x.end('uses-permission')
    x.start('application', [('label', T_STRING, 'Second Look'), ('icon', T_REF, IC_LAUNCHER),
                            ('theme', T_REF, theme_id), ('allowBackup', T_BOOL, 0),
                            ('hardwareAccelerated', T_BOOL, 0xffffffff)])
    x.start('activity', [('name', T_STRING, PACKAGE + '.MainActivity'), ('exported', T_BOOL, 0xffffffff),
                         ('launchMode', T_INT_DEC, 2),  # singleTask
                         ('configChanges', T_INT_HEX, 0x0080 | 0x0020 | 0x0400 | 0x0800 | 0x0100 | 0x0200),
                         ('windowSoftInputMode', T_INT_HEX, 0x10)])  # adjustResize
    filters = [
        (['android.intent.action.MAIN'], ['android.intent.category.LAUNCHER'], []),
        (['android.intent.action.SEND'], ['android.intent.category.DEFAULT'], ['text/plain', 'application/x-chess-pgn', 'application/vnd.chess-pgn']),
        (['android.intent.action.VIEW'], ['android.intent.category.DEFAULT', 'android.intent.category.BROWSABLE'], ['application/x-chess-pgn', 'application/vnd.chess-pgn']),
    ]
    for actions, cats, mimes in filters:
        x.start('intent-filter')
        for a in actions:
            x.start('action', [('name', T_STRING, a)]); x.end('action')
        for c in cats:
            x.start('category', [('name', T_STRING, c)]); x.end('category')
        for m in mimes:
            x.start('data', [('mimeType', T_STRING, m)]); x.end('data')
        x.end('intent-filter')
    x.end('activity')
    x.start('receiver', [('name', T_STRING, PACKAGE + '.UpdateCheck'), ('exported', T_BOOL, 0xffffffff)])
    x.start('intent-filter')
    for a in ['android.intent.action.BOOT_COMPLETED', 'android.intent.action.MY_PACKAGE_REPLACED']:
        x.start('action', [('name', T_STRING, a)]); x.end('action')
    x.end('intent-filter')
    x.end('receiver')
    x.start('provider', [('name', T_STRING, PACKAGE + '.UpdateFiles'), ('authorities', T_STRING, PACKAGE + '.updates'),
                         ('exported', T_BOOL, 0), ('grantUriPermissions', T_BOOL, 0xffffffff)])
    x.end('provider')
    x.end('application')
    x.end('manifest')
    return x.build()


def adaptive_icon():
    x = Xml()
    x.start('adaptive-icon')
    x.start('background', [('drawable', T_REF, IC_BG)]); x.end('background')
    x.start('foreground', [('drawable', T_REF, IC_FG)]); x.end('foreground')
    x.end('adaptive-icon')
    return x.build()


def config(density=0, sdk=0):
    c = bytearray(64)
    struct.pack_into('<I', c, 0, 64)
    struct.pack_into('<H', c, 14, density)
    struct.pack_into('<H', c, 24, sdk)
    return bytes(c)


def arsc(paths):
    """paths: {'xxxhdpi': [launcher_png, fg_png, bg_png], 'anydpi': [launcher_xml, None, None]}"""
    values = [p for group in paths.values() for p in group if p]
    gpool = string_pool(values, utf8=False)
    keys = ['ic_launcher', 'ic_launcher_fg', 'ic_launcher_bg']
    types = ['mipmap']

    def type_chunk(cfg, files):
        n = len(files)
        entries = b''
        offsets = []
        for i, f in enumerate(files):
            if f is None:
                offsets.append(0xffffffff)
                continue
            offsets.append(len(entries))
            entries += struct.pack('<HHI', 8, 0, i) + struct.pack('<HBBI', 8, 0, T_STRING, values.index(f))
        header_size = 20 + len(cfg)
        entries_start = header_size + 4 * n
        size = entries_start + len(entries)
        return (struct.pack('<HHIBBHII', 0x0201, header_size, size, 1, 0, 0, n, entries_start) + cfg
                + b''.join(struct.pack('<I', o) for o in offsets) + entries)

    spec = struct.pack('<HHIBBHI', 0x0202, 16, 16 + 4 * 3, 1, 0, 0, 3) + struct.pack('<III', 0x0100 | 0x0400, 0x0100, 0x0100)
    tchunks = type_chunk(config(640, 4), paths['xxxhdpi']) + type_chunk(config(0xfffe, 26), paths['anydpi'])
    tpool = string_pool(types)
    kpool = string_pool(keys)
    header_size = 288
    name = PACKAGE.encode('utf-16-le').ljust(256, b'\0')
    type_strings = header_size
    key_strings = header_size + len(tpool)
    body = tpool + kpool + spec + tchunks
    pkg = struct.pack('<HHII', 0x0200, header_size, header_size + len(body), 0x7f) + name + struct.pack(
        '<IIIII', type_strings, len(types), key_strings, len(keys), 0) + body
    content = gpool + pkg
    return struct.pack('<HHII', 0x0002, 12, 12 + len(content), 1) + content


def main():
    dex, web, res, out = sys.argv[1:5]
    theme = int(sys.argv[5], 0) if len(sys.argv) > 5 else 0x01030129
    png = {
        'legacy': 'res/mipmap-xxxhdpi-v4/ic_launcher.png',
        'fg': 'res/mipmap-xxxhdpi-v4/ic_launcher_fg.png',
        'bg': 'res/mipmap-xxxhdpi-v4/ic_launcher_bg.png',
        'xml': 'res/mipmap-anydpi-v26/ic_launcher.xml',
    }
    table = arsc({'xxxhdpi': [png['legacy'], png['fg'], png['bg']], 'anydpi': [png['xml'], None, None]})
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('AndroidManifest.xml', manifest(theme))
        z.writestr(zipfile.ZipInfo('resources.arsc'), table, compress_type=zipfile.ZIP_STORED)
        z.write(dex, 'classes.dex')
        z.write(os.path.join(res, 'ic_legacy.png'), png['legacy'], compress_type=zipfile.ZIP_STORED)
        z.write(os.path.join(res, 'ic_fg.png'), png['fg'], compress_type=zipfile.ZIP_STORED)
        z.write(os.path.join(res, 'ic_bg.png'), png['bg'], compress_type=zipfile.ZIP_STORED)
        z.writestr(png['xml'], adaptive_icon())
        for root, _, files in os.walk(web):
            for f in sorted(files):
                full = os.path.join(root, f)
                rel = os.path.relpath(full, web).replace(os.sep, '/')
                z.write(full, 'assets/www/' + rel)
    print('wrote', out)


if __name__ == '__main__':
    main()
