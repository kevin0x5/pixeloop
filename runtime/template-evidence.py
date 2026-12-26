import json
import sys
from pathlib import Path

from PIL import Image

from renderer import evidence


def sampled_palette(path, frame):
    with Image.open(path) as image:
        grid = image.convert("RGB").resize((96, 54), Image.Resampling.NEAREST)
    samples = grid.width * grid.height
    ranked = sorted(grid.getcolors(samples), key=lambda item: (-item[0], item[1]))
    return {"frame": frame, "samples": samples, "colors": [
        {"rgb": "#%02X%02X%02X" % color, "percent": round(100 * count / samples, 2)}
        for count, color in ranked[:8]
    ]}


if __name__ == "__main__":
    request = json.loads(Path(sys.argv[1]).read_text())
    result = evidence(request["manifest"], request)
    frames = result["frames"]
    if frames:
        result["sampledPalette"] = sampled_palette(request["poster"], frames[len(frames) // 2]["frame"])
    print(json.dumps(result, ensure_ascii=False))
