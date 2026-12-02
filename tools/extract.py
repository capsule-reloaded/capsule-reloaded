"""Makes the remake's game data (public/data) from an installed copy of the original Capsule SE.

  py -3 tools/extract.py [--src "C:/path/to/Capsule SE"] [--out public/data]

Needs Pillow. What it writes:

  pictures/<name>.png   every picture of the skin archive (Skins/CapsuleSE.dmp), decoded: the GIFs with
                        their exact palette colours, the four greyscale JPEG backgrounds as Pillow (libjpeg)
                        decodes them. Both were checked against the original's memory after loading: the
                        same pixels (spec: system-behaviour, section 3).
  sounds/<name>.wav     the sounds as they are in the archive (IMA ADPCM; the game decodes them itself,
                        src/engine/wav.ts, bit for bit as Windows' codec does)
  languages/*.txt       the language files (UTF-16), with the texts of the shareware's trial and unlock
                        screens (strings 68 to 71 and 73 to 82) replaced by "-": Capsule Reloaded is the
                        full game and has no such screens
  index.json            the list of all files, for the loader

Archive format (spec: engine-app 12.2): "DMP2", u32 count, then per entry u16 name length, name,
u32 offset; each entry's data starts with a u32 (0) and its u32 size.
"""
import argparse
import io
import json
import os
import struct
import sys

from PIL import Image

DEFAULT_SRC = r'C:\Users\erwin\Dropbox\Capsule SE'

# strings of language<n>.txt that only the shareware's trial and unlock screens use
SHAREWARE_STRINGS = set(range(68, 72)) | set(range(73, 83))


def without_shareware_texts(data):
    """A language file with its shareware texts replaced by "-" (the line stays, so the numbering does too)."""
    lines = data.decode('utf-16').split('\r\n')
    for i in SHAREWARE_STRINGS:
        if i < len(lines) and lines[i]:
            lines[i] = '-'
    return b'\xff\xfe' + '\r\n'.join(lines).encode('utf-16-le')


def read_pack(path):
    b = open(path, 'rb').read()
    if b[:4] != b'DMP2':
        raise SystemExit('%s is not a DMP2 archive' % path)
    count = struct.unpack_from('<I', b, 4)[0]
    o = 8
    entries = []
    for _ in range(count):
        n = struct.unpack_from('<H', b, o)[0]
        o += 2
        name = b[o:o + n].decode('latin1')
        o += n
        entries.append((name, struct.unpack_from('<I', b, o)[0]))
        o += 4
    files = {}
    for name, off in entries:
        size = struct.unpack_from('<I', b, off + 4)[0]
        files[name] = b[off + 8:off + 8 + size]
    return files


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', default=DEFAULT_SRC)
    ap.add_argument('--out', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'data'))
    a = ap.parse_args()
    out = os.path.normpath(a.out)
    pack = read_pack(os.path.join(a.src, 'Skins', 'CapsuleSE.dmp'))
    index = {'pictures': {}, 'sounds': {}, 'files': {}}
    for name, data in sorted(pack.items()):
        base = name.split('/')[-1]
        stem, ext = os.path.splitext(base)
        ext = ext.lower()
        if ext in ('.gif', '.jpg'):
            im = Image.open(io.BytesIO(data))
            im = im.convert('L') if im.mode == 'L' else im.convert('RGB')
            rel = 'pictures/%s.png' % stem.lower()
            os.makedirs(os.path.dirname(os.path.join(out, rel)), exist_ok=True)
            im.save(os.path.join(out, rel), optimize=True)
            index['pictures'][base] = rel
        elif ext == '.wav':
            rel = 'sounds/%s' % base.lower()
            os.makedirs(os.path.dirname(os.path.join(out, rel)), exist_ok=True)
            open(os.path.join(out, rel), 'wb').write(data)
            index['sounds'][base] = rel
        # palette.bmp: not used by the game
    lang = os.path.join(a.src, 'Languages')
    for f in sorted(os.listdir(lang)):
        if not f.lower().endswith('.txt'):
            continue
        rel = 'languages/%s' % f.lower()
        os.makedirs(os.path.dirname(os.path.join(out, rel)), exist_ok=True)
        data = open(os.path.join(lang, f), 'rb').read()
        if f.lower().startswith('language'):
            data = without_shareware_texts(data)
        open(os.path.join(out, rel), 'wb').write(data)
        index['files']['Languages/' + f] = rel
    with open(os.path.join(out, 'index.json'), 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(index, fh, indent=1, sort_keys=True)
        fh.write('\n')
    total = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(out) for f in fs)
    print('%d pictures, %d sounds, %d language files -> %s (%.1f MB)' % (
        len(index['pictures']), len(index['sounds']), len(index['files']), out, total / 1e6))


if __name__ == '__main__':
    sys.exit(main())
