# Сетка из крупных планов: python3 render/grid.py [папка] — берёт папку из renders, рядом кладёт <папка>-setka.jpg
import glob, os, sys
from PIL import Image
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'renders'); NAME = sys.argv[1] if len(sys.argv) > 1 else 'closeups-coast'; F = sorted(glob.glob(f'{D}/{NAME}/*.png'))
ROWS, W, GAP = [2, 3, 1, 3, 2, 3] + ([2] if len(F) > 14 else []), 3840, 12                       # кадров в каждом ряду, ширина и зазор
rows, y, i = [], 0, 0
for n in ROWS:
    im = [Image.open(f).convert('RGB') for f in F[i:i + n]]; i += n; w = (W - GAP * (n - 1)) / n; h = round(min(w * a.height / a.width for a in im)); rows.append((im, w, h, y)); y += h + GAP
S = Image.new('RGB', (W, y - GAP), (9, 11, 13))
for im, w, h, y in rows:
    for k, a in enumerate(im): x0, x1 = round(k * (w + GAP)), round(k * (w + GAP) + w); S.paste(a.resize((x1 - x0, h), Image.LANCZOS), (x0, y))
S.save(f'{D}/{NAME}-setka.jpg', quality=95, subsampling=0); print(S.size, len(F))
