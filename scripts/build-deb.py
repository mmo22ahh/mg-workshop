#!/usr/bin/env python3
import io
import os
import tarfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UNPACKED = os.path.join(ROOT, 'dist', 'linux-unpacked')
ICON_PNG = os.path.join(ROOT, 'assets', 'icon.png')
OUT_DEB = os.path.join(ROOT, 'dist', 'demo_2.0.0_amd64.deb')

if not os.path.isdir(UNPACKED):
    raise SystemExit('dist/linux-unpacked not found; run npm run build:linux first')


def add_bytes_to_tar(tf, arcname, data, mode=0o644):
    ti = tarfile.TarInfo(name=arcname)
    ti.size = len(data)
    ti.mode = mode
    ti.uid = 0
    ti.gid = 0
    ti.uname = 'root'
    ti.gname = 'root'
    ti.mtime = int(time.time())
    tf.addfile(ti, io.BytesIO(data))


def add_dir_to_tar(tf, arcname, mode=0o755):
    ti = tarfile.TarInfo(name=arcname)
    ti.type = tarfile.DIRTYPE
    ti.mode = mode
    ti.uid = 0
    ti.gid = 0
    ti.uname = 'root'
    ti.gname = 'root'
    ti.mtime = int(time.time())
    tf.addfile(ti)


# 1. Build data.tar.gz
data_buf = io.BytesIO()
total_bytes = 0
created_dirs = set()


def ensure_dirs(tf, path_str):
    parts = path_str.strip('/').split('/')
    cur = '.'
    if cur not in created_dirs:
        add_dir_to_tar(tf, './')
        created_dirs.add(cur)
    for part in parts:
        if not part or part == '.':
            continue
        cur = f'{cur}/{part}'
        if cur not in created_dirs:
            add_dir_to_tar(tf, cur + '/')
            created_dirs.add(cur)


with tarfile.open(fileobj=data_buf, mode='w:gz', format=tarfile.USTAR_FORMAT) as tf:
    ensure_dirs(tf, 'opt/demo')
    for dirpath, dirnames, filenames in os.walk(UNPACKED):
        dirnames[:] = sorted(d for d in dirnames if d != '.DS_Store')
        rel_dir = os.path.relpath(dirpath, UNPACKED)
        target_dir = 'opt/demo' if rel_dir == '.' else f'opt/demo/{rel_dir}'
        ensure_dirs(tf, target_dir)

        for fn in sorted(filenames):
            if fn == '.DS_Store':
                continue
            full_path = os.path.join(dirpath, fn)
            if os.path.islink(full_path):
                link_target = os.readlink(full_path)
                ti = tarfile.TarInfo(name=f'./{target_dir}/{fn}')
                ti.type = tarfile.SYMTYPE
                ti.linkname = link_target
                ti.mode = 0o777
                ti.uid = 0
                ti.gid = 0
                ti.uname = 'root'
                ti.gname = 'root'
                ti.mtime = int(time.time())
                tf.addfile(ti)
                continue

            with open(full_path, 'rb') as f:
                raw = f.read()
            total_bytes += len(raw)
            src_mode = os.stat(full_path).st_mode
            mode = 0o755 if (src_mode & 0o111) else 0o644
            add_bytes_to_tar(tf, f'./{target_dir}/{fn}', raw, mode=mode)

    # Wrapper launcher in /usr/bin/demo (passes --no-sandbox for Ubuntu 24.04/26.04 AppArmor compatibility)
    ensure_dirs(tf, 'usr/bin')
    wrapper = b'#!/bin/sh\nexec /opt/demo/demo --no-sandbox "$@"\n'
    total_bytes += len(wrapper)
    add_bytes_to_tar(tf, './usr/bin/demo', wrapper, mode=0o755)

    # Desktop icon
    ensure_dirs(tf, 'usr/share/icons/hicolor/1024x1024/apps')
    with open(ICON_PNG, 'rb') as f:
        icon_bytes = f.read()
    total_bytes += len(icon_bytes)
    add_bytes_to_tar(tf, './usr/share/icons/hicolor/1024x1024/apps/demo.png', icon_bytes, mode=0o644)

    # .desktop entry
    ensure_dirs(tf, 'usr/share/applications')
    desktop_entry = (
        '[Desktop Entry]\n'
        'Name=demo\n'
        'Comment=demo Auto Workshop Management\n'
        'Exec=/usr/bin/demo %U\n'
        'Terminal=false\n'
        'Type=Application\n'
        'Icon=demo\n'
        'StartupWMClass=demo\n'
        'Categories=Office;\n'
    ).encode('utf-8')
    total_bytes += len(desktop_entry)
    add_bytes_to_tar(tf, './usr/share/applications/demo.desktop', desktop_entry, mode=0o644)

data_tar_gz = data_buf.getvalue()

# 2. Build control.tar.gz
installed_kb = max(1, (total_bytes + 1023) // 1024)
control_txt = (
    'Package: demo\n'
    'Version: 2.0.0\n'
    'Section: utils\n'
    'Priority: optional\n'
    'Architecture: amd64\n'
    f'Installed-Size: {installed_kb}\n'
    'Maintainer: demo <demo@local.app>\n'
    'Depends: libgtk-3-0t64 | libgtk-3-0, libnss3, libxss1, libasound2t64 | libasound2, xdg-utils\n'
    'Description: demo Auto Repair Workshop Management App\n'
    ' Desktop workshop management application for auto maintenance.\n'
).encode('utf-8')

postinst = (
    '#!/bin/sh\n'
    'set -e\n'
    'if command -v update-desktop-database >/dev/null 2>&1; then\n'
    '  update-desktop-database -q /usr/share/applications || true\n'
    'fi\n'
    'if command -v gtk-update-icon-cache >/dev/null 2>&1; then\n'
    '  gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor || true\n'
    'fi\n'
    'exit 0\n'
).encode('utf-8')

postrm = (
    '#!/bin/sh\n'
    'set -e\n'
    'if command -v update-desktop-database >/dev/null 2>&1; then\n'
    '  update-desktop-database -q /usr/share/applications || true\n'
    'fi\n'
    'exit 0\n'
).encode('utf-8')

ctrl_buf = io.BytesIO()
with tarfile.open(fileobj=ctrl_buf, mode='w:gz', format=tarfile.USTAR_FORMAT) as tf:
    add_dir_to_tar(tf, './')
    add_bytes_to_tar(tf, './control', control_txt, mode=0o644)
    add_bytes_to_tar(tf, './postinst', postinst, mode=0o755)
    add_bytes_to_tar(tf, './postrm', postrm, mode=0o755)

control_tar_gz = ctrl_buf.getvalue()

# 3. Assemble standard Debian AR archive
def ar_member(name, data):
    # Standard Debian ar header: 16-char name, 12-char mtime, 6-char uid, 6-char gid, 8-char mode, 10-char size, 2-char end
    mtime = str(int(time.time())).ljust(12)
    header = (
        f'{name:<16}'
        f'{mtime}'
        f'{"0":<6}'
        f'{"0":<6}'
        f'{"100644":<8}'
        f'{len(data):<10}'
        '`\n'
    ).encode('ascii')
    assert len(header) == 60
    pad = b'\n' if (len(data) % 2 == 1) else b''
    return header + data + pad


debian_binary = b'2.0\n'
deb_bytes = (
    b'!<arch>\n'
    + ar_member('debian-binary', debian_binary)
    + ar_member('control.tar.gz', control_tar_gz)
    + ar_member('data.tar.gz', data_tar_gz)
)

with open(OUT_DEB, 'wb') as f:
    f.write(deb_bytes)

print(f'Built {OUT_DEB} ({len(deb_bytes) / (1024 * 1024):.1f} MB, Installed-Size: {installed_kb} KB)')
