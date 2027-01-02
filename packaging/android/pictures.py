"""Prints the pictures of a folder side by side as one small JPEG in base64."""
import base64, glob, io, sys
from PIL import Image
files = sorted(glob.glob(sys.argv[1] + "/*.png"))
sheet = Image.new("RGB", (310 * max(len(files), 1), 670))
for i, f in enumerate(files):
    sheet.paste(Image.open(f).convert("RGB").resize((300, 667)), (i * 310, 0))
b = io.BytesIO()
sheet.save(b, "JPEG", quality=60)
t = base64.b64encode(b.getvalue()).decode()
for i in range(0, len(t), 2000):
    print("PICTURE", t[i:i + 2000])
