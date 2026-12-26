"""Small, local image measurements. No file names or EXIF data in the output."""
from collections import Counter
import json
import math
import os
import shutil
import statistics
import subprocess
import sys
import warnings
from PIL import Image, ImageChops, ImageFilter, ImageOps, ImageStat

warnings.simplefilter("error", Image.DecompressionBombWarning)


def box(x, y, w, h, width, height):
    return [round(v, 5) for v in (x / width, y / height, w / width, h / height)]


def pixels(pic):
    return pic.get_flattened_data() if hasattr(pic, "get_flattened_data") else pic.getdata()


def groups(pic, bg):
    """Look for evenly sized, separated patches of relatively uniform fill.
    Do not label a color patch as an object or infer what it represents."""
    w, h = pic.size
    data = list(pixels(pic))
    colors = Counter((r >> 5, g >> 5, b >> 5) for r, g, b in data)
    found = []
    for rgb, freq in colors.most_common(10):
        base = [c * 32 + 16 for c in rgb]
        if freq < w * h * .009 or math.dist(base, bg) < 70:
            continue
        if any(math.dist(base, seen) < 46 for seen, _ in found):
            continue
        cells = set(i for i, color in enumerate(data) if math.dist(base, color) < 55)
        pieces = []
        while cells:
            q = [cells.pop()]
            lo = top = max(w, h)
            hi = bot = 0
            for index in q:
                x, y = index % w, index // w
                lo, hi = min(lo, x), max(hi, x)
                top, bot = min(top, y), max(bot, y)
                for other in (index-w, index+w, index-1 if x else -1, index+1 if x+1 < w else -1):
                    if other in cells:
                        q.append(other)
                        cells.remove(other)
            a, b = hi-lo+1, bot-top+1
            if (len(q) >= w*h*.003 and len(q) >= a*b*.67 and .52 <= a/b <= 1.95
                    and min(a, b) >= 6 and len(pieces) < 40):
                pieces.append((lo, top, a, b))
        by_size = []
        for _, _, a, b in pieces:
            same = [r for r in pieces if abs(r[2]/a-1)<.19 and abs(r[3]/b-1)<.19]
            if len(same) > len(by_size):
                by_size = same
        if 3 <= len(by_size) <= 20:
            row = statistics.median(r[3] for r in by_size)
            ymin = min(r[1] for r in by_size)
            by_size.sort(key=lambda r: (round((r[1]-ymin)/row), r[0]))
            found.append((base, by_size))
    def duplicate(a, b):
        return sum(any(abs(x-u)<w*.03 and abs(y-v)<h*.03 for u,v,_,_ in b) for x,y,_,_ in a) > len(a)*.55
    chosen = []
    for color, rects in sorted(found, key=lambda pair: -len(pair[1])):
        if not any(duplicate(rects, known) for _, known in chosen):
            chosen.append((color, rects))
    return [{"rgb": color, "boxes": [box(*r, w, h) for r in rects]} for color, rects in chosen[:3]]


def recognize(pic, path, helper, spoken):
    if not helper:
        return {}
    try:
        pic.save(path, format="JPEG", quality=92)
        if helper != "system":
            args = [helper, path] + (["photo"] if spoken else [])
            data = subprocess.check_output(args, timeout=5, stderr=subprocess.DEVNULL)
            return json.loads(data)
        binary = shutil.which("tesseract")
        if not binary:
            return {}
        data = subprocess.check_output([binary, path, "stdout", "--psm", "11", "tsv"],
                                       timeout=5, stderr=subprocess.DEVNULL, text=True)
        words = []
        for line in data.splitlines()[1:]:
            fields = line.split('\t')
            if len(fields)==12 and float(fields[10])>=65 and fields[-1].strip():
                words.append({"text": fields[-1][:160], "box": box(*map(int, fields[6:10]), *pic.size)})
        return {"words": words[:48]}
    except (OSError, ValueError, subprocess.SubprocessError):
        return {}


def label_context(heat, words):
    """Keep an isolated illustration and its label together across a push-in.
    Only use columns bounded by whitespace. Busy scenes stay untouched."""
    if not words:
        return
    w, h = heat.size
    mask = heat.point(lambda x: 255 if x > 38 else 0)
    occupied, _ = mask.getprojection()
    gap = max(2, round(w*.025))
    for word in words:
        x, y, width, height = word["box"]
        left, right = max(0, math.floor(x*w)), min(w, math.ceil((x+width)*w))
        while left > 0 and any(occupied[max(0,left-gap):left]):
            left -= 1
        while right < w and any(occupied[right:right+gap]):
            right += 1
        if right-left > .55*w or right <= left:
            continue
        if any(left <= (b[0]+b[2]/2)*w <= right for other in words
               if other is not word for b in [other["box"]]):
            continue
        bounds = mask.crop((left,0,right,h)).getbbox()
        if not bounds:
            continue
        a, top, b, bottom = bounds
        if (bottom-top) < 2.5*height*h or (bottom-top) > .86*h:
            continue
        if abs((left+(a+b)/2)/w-(x+width/2)) > .09:
            continue
        word["subject"] = box(left+a,top,b-a,bottom-top,w,h)


def panels(heat):
    """Use only well separated illustrations on a quiet background."""
    w, h = heat.size
    if min(w, h) < 50:
        return []
    mask = heat.filter(ImageFilter.MedianFilter(3)).point(lambda x: 255 if x > 43 else 0)
    if not .025 < ImageStat.Stat(mask).mean[0]/255 < .55:
        return []
    for axis in (0, 1):
        view = mask if not axis else mask.transpose(Image.Transpose.TRANSPOSE)
        a, b = view.size
        columns = list(pixels(view.resize((a, 1), Image.Resampling.BOX)))
        runs = []
        for i, value in enumerate(columns):
            if value < 6:
                continue
            if not runs or i - runs[-1][1] > a*.056:
                runs.append([i, i+1])
            else:
                runs[-1][1] = i+1
        if not 2 <= len(runs) <= 4:
            continue
        result = []
        for l, r in runs:
            piece = view.crop((l, 0, r, b))
            x, y, u, v = piece.getbbox()
            if (min((r-l)/a, (v-y)/b) < .095 or
                    max((r-l)/a, (v-y)/b) > .87 or
                    piece.histogram()[255] < a*b*.012 or
                    l < a*.02 or r > a*.98 or y < b*.02 or v > b*.98):
                break
            bounds = (l+x, y, u-x, v-y) if not axis else (y, l+x, v-y, u-x)
            result.append(box(*bounds, w, h))
        if len(result) == len(runs):
            return result
    return []


def regular_surface(gray):
    """Repeated, aligned edges across most of a surface, in either orientation."""
    if min(gray.size) < 64:
        return False
    # For each scan line, locate narrow bright or dark seams, then
    # compare their spacing across the frame. Works under perspective.
    def spacing(line):
        peaks = []
        for i in range(2, len(line)-2):
            left, right = line[i]-line[i-2], line[i]-line[i+2]
            if left*right <= 0 or min(abs(left), abs(right)) < 16:
                continue
            if not peaks or i-peaks[-1] > 3:
                peaks.append(i)
        if len(peaks) < 6 or peaks[-1]-peaks[0] < len(line)*.55:
            return 0
        steps = [b-a for a,b in zip(peaks, peaks[1:])]
        period = statistics.median(steps)
        if sum(abs(v-period) <= period*.22 for v in steps) >= .72*len(steps):
            return period
        return 0

    for axis in (gray, gray.transpose(Image.Transpose.TRANSPOSE)):
        w, h = axis.size
        periods = [spacing(list(pixels(axis.crop((0, y, w, y+1)))))
                   for y in range(h//10, 9*h//10, max(1, h//20))]
        typical = statistics.median(periods)
        if typical >= 5 and sum(abs(p-typical) <= typical*.3 for p in periods) >= .62*len(periods):
            return True
    return False


def analyze(path, temp, helper, full, spoken=False):
    with Image.open(path, formats=["JPEG", "PNG", "WEBP"]) as original:
        if getattr(original, "n_frames", 1) != 1:
            raise ValueError("not a still")
        thumb = ImageOps.exif_transpose(original)
        size = thumb.size
        thumb.thumbnail((1440,1440))
        alpha = thumb.convert("RGBA")
        pic = Image.new("RGB", thumb.size, "white")
        pic.paste(alpha, mask=alpha.getchannel("A"))
    pic_small = pic.copy()
    pic_small.thumbnail((190,190))
    w, h = pic_small.size
    perimeter = Image.new("L", (w, h), 255)
    if min(w, h)>6:
        perimeter.paste(0, (3,3,w-3,h-3))
    bg = ImageStat.Stat(pic_small, perimeter).median
    gray = pic_small.convert("L")
    edge = ImageChops.difference(gray, gray.filter(ImageFilter.GaussianBlur(1.7)))
    contrast = ImageStat.Stat(gray).stddev[0]
    sharpness = ImageStat.Stat(edge).mean[0]
    heat = ImageChops.difference(pic_small, Image.new("RGB", (w, h), tuple(bg))).convert("L")
    interest = ImageChops.add(heat, edge.point(lambda n:min(255, n*6)))
    def fraction(values, q):
        s = sum(values)*q
        for i, v in enumerate(values):
            s -= v
            if s<=0:
                return i
        return len(values)-1
    def extent(dim):
        vals = list(pixels(interest.resize(dim, Image.Resampling.BOX)))
        vals = [max(0,v-min(vals))**1.5 for v in vals]
        if not sum(vals):
            return 0, len(vals)
        return fraction(vals,.035), fraction(vals,.965)+1
    x1, x2 = extent((w,1))
    y1, y2 = extent((1,h))
    result = dict(size=size, background=bg, focus=box(x1,y1,x2-x1,y2-y1,w,h),
                  contrast=round(contrast,2), sharpness=round(sharpness,2),
                  exposure=round(ImageStat.Stat(gray).mean[0],2),
                  fingerprint=pic_small.resize((9,9),Image.Resampling.BOX).tobytes().hex())
    if full:
        # Transient grid for comparing adjacent states. Never copied to the project.
        result["grid"] = pic_small.resize((40,40), Image.Resampling.BOX).tobytes().hex()
        result["panels"] = panels(heat)
        result["groups"] = groups(pic_small, bg)
        result.update(recognize(pic, temp, helper, spoken))
        label_context(heat, result.get("words", []))
        if spoken:
            if not result.get("words") and not result.get("faces") and regular_surface(gray):
                result["regularSurface"] = True
            # Keep only colors that occupy a visible share of the image.
            bins = Counter(tuple(c//32 for c in rgb) for rgb in pixels(pic_small)
                           if max(rgb)-min(rgb)>58 and max(rgb)>102)
            result["colors"] = [{"rgb": [c*32+16 for c in key], "share": round(n/(w*h), 4)}
                                for key, n in bins.most_common(8) if n/(w*h)>=.025]
    return result


if __name__=="__main__":
    work, helper, mode, *paths = sys.argv[1:]
    temp = os.path.join(work, "upright.jpg")
    rows = []
    for path in paths:
        try:
            rows.append(analyze(path, temp, helper, mode!="quick", mode=="spoken"))
        except (OSError, ValueError, Image.DecompressionBombError, Image.DecompressionBombWarning):
            rows.append(None)
    print(json.dumps(rows, ensure_ascii=False))
