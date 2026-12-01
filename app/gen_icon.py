# -*- coding: utf-8 -*-
"""生成 512x512 应用图标：python gen_icon.py"""
import os
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__))
S = 512
im = Image.new("RGB", (S, S), (251, 248, 243))
d = ImageDraw.Draw(im)
d.rounded_rectangle([0, 0, S-1, S-1], radius=104, fill=(251, 248, 243))
d.rounded_rectangle([28, 28, S-28, S-28], radius=84, fill=(255, 255, 255), outline=(228, 216, 200), width=4)
# 一条时间轴
d.line([86, 300, S-86, 300], fill=(200, 176, 150), width=7)
for x, col in [(140, (181, 70, 47)), (256, (63, 122, 94)), (372, (181, 70, 47))]:
    d.ellipse([x-15, 285, x+15, 315], fill=(255, 255, 255), outline=col, width=9)
FONT = os.environ.get("SHIKE_FONT") or next((p for p in [
    r"C:\Windows\Fonts\msyhbd.ttc",
    "/System/Library/Fonts/PingFang.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
] if os.path.exists(p)), None)
f = ImageFont.truetype(FONT, 150) if FONT else ImageFont.load_default()
txt = "拾刻"
w = d.textlength(txt, font=f)
d.text(((S-w)/2, 96), txt, font=f, fill=(31, 26, 22))
im.save(os.path.join(HERE, "icon.png"))
print("icon ok")
