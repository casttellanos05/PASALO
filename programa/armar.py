# Arma los programas de Windows y Mac. Uso (desde pasalo/): python programa/armar.py RUTA_DE_go.exe
import os, shutil, struct, subprocess, sys, zipfile
GO = os.path.abspath(sys.argv[1]); AQUI = os.path.dirname(os.path.abspath(__file__)); RAIZ = os.path.dirname(AQUI)
WEB = os.path.join(AQUI, 'web'); SAL = os.path.join(RAIZ, 'descargas'); VER = '3.1'
shutil.rmtree(WEB, ignore_errors=True); os.makedirs(WEB + '/img'); os.makedirs(SAL, exist_ok=True)
for de, a in [('programa/pc.html', 'pc.html'), ('programa/cel.html', 'cel.html'), ('programa/inicio.html', 'inicio.html'), ('app.css', 'app.css'), ('tienda.css', 'tienda.css'), ('marcelino.js', 'marcelino.js'),
              ('lib/qrcode.js', 'qrcode.js'), ('icons/icon-192.png', 'icono.png'), ('icons/gatito.png', 'gatito.png'), ('img/radio.wav', 'img/radio.wav')]:
    shutil.copy(os.path.join(RAIZ, de), os.path.join(WEB, a))
shutil.copytree(os.path.join(RAIZ, 'img/m'), WEB + '/img/m')
for a in ('index.html', 'app.js', 'manifest.webmanifest', 'lib/peerjs.min.js', 'lib/qrcode.js', 'icons/gatito.png', 'icons/icon-192.png', 'icons/icon-512.png'):
    os.makedirs(os.path.dirname(f'{WEB}/internet/{a}'), exist_ok=True); shutil.copy(os.path.join(RAIZ, a), f'{WEB}/internet/{a}')

def recurso_icono(ico, sal):
    """Archivo COFF (.syso) con el ícono, para que el .exe muestre al gatito."""
    d = open(ico, 'rb').read(); n = struct.unpack('<3H', d[:6])[2]
    ims, grupo = [], struct.pack('<3H', 0, 1, n)
    for i in range(n):
        e = d[6 + 16 * i:22 + 16 * i]; tam, pos = struct.unpack('<2I', e[8:]); ims.append(d[pos:pos + tam]); grupo += e[:12] + struct.pack('<H', i + 1)
    hojas = ims + [grupo]
    dr = lambda k: struct.pack('<IIHHHH', 0, 0, 0, 0, 0, k)
    # raíz -> tipo (3 = imagen, 14 = grupo) -> id -> idioma -> datos
    t_ids = 16 + 16; t_grp = t_ids + 16 + 8 * n; t_leng = t_grp + 16 + 8; t_dat = t_leng + 24 * (n + 1); t_bin = t_dat + 16 * (n + 1)
    A = 0x80000000
    b = dr(2) + struct.pack('<4I', 3, A | t_ids, 14, A | t_grp)
    b += dr(n) + b''.join(struct.pack('<2I', i + 1, A | (t_leng + 24 * i)) for i in range(n))
    b += dr(1) + struct.pack('<2I', 1, A | (t_leng + 24 * n))
    for i in range(n + 1): b += dr(1) + struct.pack('<2I', 0x409, t_dat + 16 * i)
    pos, cuerpo, rel = t_bin, b'', b''
    for i, h in enumerate(hojas):
        b += struct.pack('<4I', pos, len(h), 0, 0); rel += struct.pack('<IIH', t_dat + 16 * i, 0, 3)   # ADDR32NB
        h += b'\0' * (-len(h) % 8); cuerpo += h; pos += len(h)
    b += cuerpo
    cab = struct.pack('<2H3I2H', 0x8664, 1, 0, 60 + len(b) + len(rel), 1, 0, 0)
    sec = b'.rsrc\0\0\0' + struct.pack('<6I2HI', 0, 0, len(b), 60, 60 + len(b), 0, n + 1, 0, 0x40000040)
    open(sal, 'wb').write(cab + sec + b + rel + b'.rsrc\0\0\0' + struct.pack('<IhHBB', 0, 1, 0, 3, 0) + struct.pack('<I', 4))
recurso_icono(os.path.join(RAIZ, 'icons/gatito.ico'), os.path.join(AQUI, 'icono_windows_amd64.syso'))

def go(so, arq, sal, extra=''):
    amb = dict(os.environ, GOOS=so, GOARCH=arq, CGO_ENABLED='0', GOTELEMETRY='off', GOTOOLCHAIN='local', GOFLAGS='-buildvcs=false')
    subprocess.run([GO, 'vet', '.'], cwd=AQUI, env=amb, check=True)
    subprocess.run([GO, 'build', '-trimpath', '-ldflags', '-s -w ' + extra, '-o', sal, '.'], cwd=AQUI, env=amb, check=True)
go('windows', 'amd64', os.path.join(SAL, 'Pasalo-Windows.exe'), '-H windowsgui')

# Mac: un solo programa para Intel y Apple Silicon
partes = []
for arq, cpu, sub in (('amd64', 0x01000007, 3), ('arm64', 0x0100000c, 0)):
    f = os.path.join(SAL, 'mac-' + arq); go('darwin', arq, f); partes.append((cpu, sub, open(f, 'rb').read())); os.remove(f)
cab, pos, cuerpo = struct.pack('>2I', 0xcafebabe, 2), 1 << 14, b''
for cpu, sub, d in partes:
    cab += struct.pack('>5I', cpu, sub, pos, len(d), 14); cuerpo += d + b'\0' * (-len(d) % (1 << 14)); pos = (1 << 14) + len(cuerpo)
universal = cab + b'\0' * ((1 << 14) - len(cab)) + cuerpo
plist = f'''<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Pásalo</string><key>CFBundleDisplayName</key><string>Pásalo</string>
<key>CFBundleIdentifier</key><string>io.github.casttellanos05.pasalo</string>
<key>CFBundleExecutable</key><string>Pasalo</string><key>CFBundleIconFile</key><string>gatito</string>
<key>CFBundlePackageType</key><string>APPL</string><key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
<key>CFBundleShortVersionString</key><string>{VER}</string><key>CFBundleVersion</key><string>{VER}</string>
<key>LSMinimumSystemVersion</key><string>12.0</string><key>LSUIElement</key><true/>
<key>NSDownloadsFolderUsageDescription</key><string>Para guardar lo que mandas desde tu cel.</string>
<key>NSLocalNetworkUsageDescription</key><string>Para recibir archivos de tu cel por Wi-Fi.</string>
<key>CFBundleURLTypes</key><array><dict><key>CFBundleURLName</key><string>Pásalo</string><key>CFBundleURLSchemes</key><array><string>pasalo</string></array></dict></array>
</dict></plist>'''
with zipfile.ZipFile(os.path.join(SAL, 'Pasalo-Mac.zip'), 'w', zipfile.ZIP_DEFLATED) as z:
    for n, d, p in (('MacOS/Pasalo', universal, 0o755), ('Info.plist', plist.encode(), 0o644), ('PkgInfo', b'APPL????', 0o644), ('Resources/gatito.icns', open(os.path.join(RAIZ, 'icons/gatito.icns'), 'rb').read(), 0o644)):
        i = zipfile.ZipInfo('Pasalo.app/Contents/' + n, (2026, 12, 12, 0, 0, 0)); i.create_system = 3; i.external_attr = (0o100000 | p) << 16; i.compress_type = zipfile.ZIP_DEFLATED; z.writestr(i, d)
for f in os.listdir(SAL): print(f, round(os.path.getsize(os.path.join(SAL, f)) / 1e6, 1), 'MB')
