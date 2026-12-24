"""Cuts the two typefaces down to the characters the game really uses (run it again after adding Japanese text).

    python .dev/fonts.py <folder with DelaGothicOne-Regular.ttf and MPLUSRounded1c-ExtraBold.ttf>

Needs fontTools and brotli. Both faces are on Google Fonts under the SIL Open Font License (fonts/OFL.txt).
"""
import glob, os, sys
from fontTools import subset
from fontTools.ttLib import TTFont

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = sys.argv[1]
latin = ''.join(map(chr, range(0x20, 0x7f))) + '\u00a0×÷−–—‘’“”…•éèêàçüöä★☆←→↑↓'
used = set()
for path in ['index.html', 'style.css'] + glob.glob('js/*.js', root_dir=root):
    with open(os.path.join(root, path), encoding='utf-8') as f:
        used |= {c for c in f.read() if ord(c) > 0x7e}
for file, out, text in [('DelaGothicOne-Regular.ttf', 'dela-gothic-one.woff2', set(latin) | used), ('MPLUSRounded1c-ExtraBold.ttf', 'mplus-rounded-1c-800.woff2', set(latin))]:
    path = glob.glob(os.path.join(src, '**', file), recursive=True)[0]
    cmap = TTFont(path).getBestCmap()
    o = subset.Options()
    o.flavor, o.hinting, o.notdef_outline = 'woff2', False, True
    o.layout_features = ['kern', 'liga', 'palt', 'tnum', 'lnum', 'vert', 'vrt2']
    font = subset.load_font(path, o)
    cut = subset.Subsetter(o)
    cut.populate(text=''.join(sorted(text)))
    cut.subset(font)
    dst = os.path.join(root, 'fonts', out)
    subset.save_font(font, dst, o)
    print(out, os.path.getsize(dst), 'bytes; not in the typeface:', ascii(''.join(sorted(c for c in text if ord(c) not in cmap))))
