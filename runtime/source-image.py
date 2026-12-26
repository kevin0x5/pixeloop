import base64
import io
import json
import os
import re
import subprocess
import tempfile
import math
import sys
import warnings

from PIL import Image, ImageOps


def phone_photo(snapshot):
    """Convert the private copy, never the user's original."""
    if sys.platform != "darwin":
        return {"error": "当前系统不支持 HEIC 照片，请转成 JPEG 或 PNG 后添加。"}
    with open(snapshot, "rb") as f:
        if f.read(12)[4:8] != b"ftyp":
            raise ValueError("invalid photo container")
    with tempfile.TemporaryDirectory(prefix="pixeloop-photo-") as folder:
        def sips(*args):
            return subprocess.run(["/usr/bin/sips", *args], timeout=25, capture_output=True,
                                  check=True, text=True).stdout
        info = sips("-g", "format", "-g", "pixelWidth", "-g", "pixelHeight", snapshot)
        fields = dict(re.findall(r"^\s*(format|pixelWidth|pixelHeight): (\w+)\s*$", info, re.M))
        if fields.get("format") not in ("heic", "heif"):
            raise ValueError("unexpected image format")
        w, h = int(fields.get("pixelWidth", 0)), int(fields.get("pixelHeight", 0))
        if min(w,h)<1 or max(w,h)>16000 or w*h>54000000:
            return {"error": "照片像素过多，请缩小后添加。"}
        decoded = os.path.join(folder, "still.png")
        sips("--matchTo", "/System/Library/ColorSync/Profiles/sRGB Profile.icc",
             "-s", "format", "png", snapshot, "--out", decoded)
        with Image.open(decoded, formats=["PNG"]) as raw:
            if sorted(raw.size) != sorted([w, h]):
                raise ValueError("invalid image bounds")
            upright = ImageOps.exif_transpose(raw)
            rgb = Image.new("RGB", upright.size, "white")
            rgb.paste(upright, mask=upright.getchannel("A") if "A" in upright.getbands() else None)
            rgb.save(snapshot, format="JPEG", quality=95, subsampling=0)
    return {}


def inspect(path, extension, output=None, region=None, thumbnail=False):
    expected = {".png": "PNG", ".jpg": "JPEG", ".jpeg": "JPEG", ".webp": "WEBP"}[extension]
    with Image.open(path, formats=[expected]) as image:
        if getattr(image, "n_frames", 1) != 1:
            return {"error": "请上传单帧静态图片，动画请先导出需要的画面。"}
        image.load()
        orientation = image.getexif().get(274, 1)
        if not output:
            width, height = image.size[::-1] if orientation in (5, 6, 7, 8) else image.size
            info = {"width": width, "height": height}
            if thumbnail:
                image.thumbnail((96, 96), Image.Resampling.LANCZOS)
                shown = ImageOps.exif_transpose(image).convert("RGBA")
                tile = Image.new("RGB", shown.size, "white")
                tile.paste(shown, mask=shown.getchannel("A"))
                buf = io.BytesIO()
                tile.save(buf, format="JPEG", quality=78)
                info["thumbnail"] = base64.b64encode(buf.getvalue()).decode("ascii")
            return info
        shown = ImageOps.exif_transpose(image) if orientation != 1 else image
        width, height = shown.size
        info = {"width": width, "height": height}
        if "A" in shown.getbands() or "transparency" in shown.info:
            info["previewBackground"] = "#ffffff"
        if region:
            x, y, w, h = [region[k] for k in ("x", "y", "width", "height")]
            shown = shown.crop((math.floor(x * width), math.floor(y * height),
                                min(width, math.ceil((x + w) * width)), min(height, math.ceil((y + h) * height))))
        shown.thumbnail((1920, 1920), Image.Resampling.LANCZOS)
        rgba = shown.convert("RGBA")
        canvas = Image.new("RGB", shown.size, "white")
        canvas.paste(rgba, mask=rgba.getchannel("A"))
        canvas.save(output, format="JPEG", quality=91, subsampling=0)
        info.update(previewWidth=shown.width, previewHeight=shown.height)
        return info


if __name__ == "__main__":
    warnings.simplefilter("error", Image.DecompressionBombWarning)
    try:
        args = sys.argv[1:]
        if len(args) == 2 and args[1] == "phone-copy":
            result = phone_photo(args[0])
        elif len(args) == 3 and args[2] == "thumbnail":
            result = inspect(*args[:2], thumbnail=True)
        else:
            result = inspect(*args[:3], region=json.loads(args[3]) if len(args) > 3 else None)
    except (Image.DecompressionBombError, Image.DecompressionBombWarning):
        result = {"error": "图片像素过多，请缩小后重新添加。"}
    except (OSError, ValueError, SyntaxError, subprocess.SubprocessError):
        result = {"error": "无法读取图片，请确认文件完整且格式与扩展名一致。"}
    print(json.dumps(result))
