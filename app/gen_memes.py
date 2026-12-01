# -*- coding: utf-8 -*-
import os
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
W, H = 640, 420
OUT = os.path.join(HERE, "memes")

def _pick(*cands):
    for p in cands:
        if p and os.path.exists(p):
            return p
    return None

FONT_B = _pick(os.environ.get("SHIKE_FONT_B"), r"C:\Windows\Fonts\msyhbd.ttc",
               "/System/Library/Fonts/PingFang.ttc",
               "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc")
FONT_R = _pick(os.environ.get("SHIKE_FONT_R"), r"C:\Windows\Fonts\msyh.ttc",
               "/System/Library/Fonts/PingFang.ttc",
               "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc")

def f(size, bold=True):
    p = FONT_B if bold else FONT_R
    return ImageFont.truetype(p, size) if p else ImageFont.load_default()

# 表情：calm / cry / shock / smug / happy / relief
def face(d, cx, cy, r, kind):
    skin = (252, 232, 205)
    line = (188, 140, 100)
    d.ellipse([cx-r, cy-r, cx+r, cy+r], fill=skin, outline=line, width=5)
    dark = (58, 48, 40)
    ee = 9  # eye radius
    if kind == "cry":
        # ^ ^ 眼
        for dx in (-r*0.38, r*0.38):
            d.arc([cx+dx-16, cy-22, cx+dx+16, cy+10], 200, 340, fill=dark, width=6)
        # 泪
        d.ellipse([cx-r*0.38-7, cy+14, cx-r*0.38+7, cy+34], fill=(120, 170, 220))
        d.ellipse([cx+r*0.38-7, cy+16, cx+r*0.38+7, cy+36], fill=(120, 170, 220))
        d.chord([cx-26, cy+14, cx+26, cy+52], 0, 180, fill=dark)
    elif kind == "shock":
        for dx in (-r*0.38, r*0.38):
            d.ellipse([cx+dx-13, cy-20, cx+dx+13, cy+6], fill=dark)
        d.ellipse([cx-18, cy+18, cx+18, cy+52], fill=dark)
    elif kind == "smug":
        for dx in (-r*0.38, r*0.38):
            d.arc([cx+dx-14, cy-16, cx+dx+14, cy+8], 180, 360, fill=dark, width=6)
        d.arc([cx-30, cy+4, cx+34, cy+44], 20, 160, fill=dark, width=6)
    elif kind == "happy":
        for dx in (-r*0.38, r*0.38):
            d.arc([cx+dx-16, cy-20, cx+dx+16, cy+6], 190, 350, fill=dark, width=7)
        d.chord([cx-34, cy+8, cx+34, cy+56], 0, 180, fill=dark)
    elif kind == "relief":
        for dx in (-r*0.38, r*0.38):
            d.arc([cx+dx-14, cy-14, cx+dx+14, cy+8], 180, 360, fill=dark, width=6)
        d.line([cx-26, cy+30, cx+26, cy+30], fill=dark, width=6)
    else:  # calm
        d.ellipse([cx-r*0.38-9, cy-14, cx-r*0.38+9, cy+4], fill=dark)
        d.ellipse([cx+r*0.38-9, cy-14, cx+r*0.38+9, cy+4], fill=dark)
        d.line([cx-24, cy+30, cx+24, cy+30], fill=dark, width=6)

MEMES = [
    ("01", "作业搞定了吗？", "新建文件夹阶段？", "cry", "拾刻 · 到点提醒"),
    ("02", "在干啥呀", "又双叒叕在摸鱼", "calm", "拾刻 · 到点提醒"),
    ("03", "组会还有 30 分钟", "你的 PPT 打开了吗", "shock", "拾刻 · 到点提醒"),
    ("04", "DDL 就剩 3 天", "人呢？", "smug", "拾刻 · 到点提醒"),
    ("05", "已完成", "这波很稳", "happy", "拾刻 · 到点提醒"),
    ("06", "已取消", "好，这事翻篇了", "relief", "拾刻 · 到点提醒"),
]

for tag, t1, t2, kind, foot in MEMES:
    im = Image.new("RGB", (W, H), (251, 248, 243))
    d = ImageDraw.Draw(im)
    # 卡片
    d.rounded_rectangle([12, 12, W-12, H-12], radius=28, fill=(255, 255, 255), outline=(228, 216, 200), width=2)
    # 顶部色条
    d.rounded_rectangle([12, 12, W-12, 26], radius=14, fill=(181, 70, 47))
    d.rectangle([12, 20, W-12, 26], fill=(181, 70, 47))
    face(d, 500, 268, 78, kind)
    d.text((48, 96), t1, font=f(52), fill=(31, 26, 22))
    d.text((48, 176), t2, font=f(30), fill=(108, 97, 86))
    d.text((48, H-70), foot, font=f(20, False), fill=(156, 138, 118))
    im.save(os.path.join(OUT, tag + ".png"), optimize=True)
    print("ok", tag, os.path.getsize(os.path.join(OUT, tag + ".png")))
