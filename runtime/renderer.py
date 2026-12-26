"""Deterministic Pillow/FFmpeg renderer for the Pixeloop motion schema."""
import argparse
from array import array
from functools import lru_cache
import hashlib
import json
import math
import re
from pathlib import Path
import subprocess
from tempfile import TemporaryFile
import unicodedata
import wave

from PIL import Image, ImageDraw, ImageFont

RATE = 48000
W, H = 768, 432
RESOLUTIONS = {"432p": (W,H), "720p": (1280,720), "1080p": (1920,1080)}
GRAPHICS = (464, 84, 747, 325)
ARIAL = "/System/Library/Fonts/Supplemental/Arial.ttf"
ARIAL_BOLD = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"
PINGFANG = "/System/Library/Fonts/PingFang.ttc"

@lru_cache(maxsize=150)
def font(size, bold=False, cjk=False):
    names = ([PINGFANG] if cjk else []) + [ARIAL_BOLD if bold else ARIAL, "DejaVuSans.ttf"]
    for name in names:
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    return ImageFont.load_default()

def dimensions(manifest):
    return RESOLUTIONS[manifest.get("resolution","432p")]

class Canvas:
    """Lay out elements in design units and draw them directly at output size."""

    def __init__(self, image):
        self.draw=ImageDraw.Draw(image)
        self.scale=image.width/W

    def units(self, points):
        return points if self.scale==1 else tuple(round(value*self.scale) for value in points)

    def stroke(self, width):
        return max(1,round(width*self.scale))

    def rectangle(self, box, *, width=1, **style):
        self.draw.rectangle(self.units(box),width=self.stroke(width),**style)

    def ellipse(self, box, *, width=1, **style):
        self.draw.ellipse(self.units(box),width=self.stroke(width),**style)

    def line(self, points, *, width=1, **style):
        path=[self.units(point) for point in points] if isinstance(points,list) else self.units(points)
        self.draw.line(path,width=self.stroke(width),**style)

    def rounded_rectangle(self, box, *, radius, **style):
        self.draw.rounded_rectangle(self.units(box),radius=self.stroke(radius),**style)

    def text(self, xy, value, size, *, bold=False, cjk=False, **style):
        face=font(self.stroke(size),bold,cjk)
        self.draw.text(self.units(xy),value,font=face,**style)

    def text_box(self, xy, value, size, bold, cjk):
        face=font(self.stroke(size),bold,cjk)
        return tuple(value/self.scale for value in self.draw.textbbox(self.units(xy),value,font=face,anchor="lt"))

def line_width(line, size, bold, scale):
    face=font(max(1,round(size*scale)),bold,any(ord(x)>0x2e80 for x in line))
    return face.getlength(line)/scale

CLOSING_PUNCTUATION="、，。！？；：）］》〉」』】”’…％"
OPENING_PUNCTUATION="（［《〈「『【“‘"

def cjk_tokens(value):
    tokens=[]
    chunks=re.findall(r"[0-9０-９]+(?:[.,:，．：][0-9０-９]+)*(?:[ \u3000]?(?:人次|分钟|公里|小时|次|元|年|月|日|%|％))?|.",value,re.DOTALL)
    for chunk in chunks:
        if tokens and (chunk in CLOSING_PUNCTUATION or tokens[-1][-1] in OPENING_PUNCTUATION):
            tokens[-1]+=chunk
        else:
            tokens.append(chunk)
    return tokens

@lru_cache(maxsize=512)
def wrap(value, max_w, size, bold, scale):
    result, line = [], ""
    words = value.split()
    if any(unicodedata.east_asian_width(c) in ("W","F") for c in value):
        words = cjk_tokens(value)
        sep = ""
    else:
        expanded = []
        for word in words:
            if line_width(word,size,bold,scale) > max_w:
                expanded.extend(word[i:i+12] for i in range(0,len(word),12))
            else:
                expanded.append(word)
        words,sep = expanded," "
    for word in words:
        nxt = line + (sep if line else "") + word
        if line and line_width(nxt,size,bold,scale)>max_w:
            result.append(line)
            line=word
        else:
            line=nxt
    if line:
        result.append(line)
    return result

def typeblock(draw, value, x, y, width, size, color, bold, maximum, measure):
    lines = wrap(value,width,size,bold,draw.scale)
    while len(lines)>maximum and size>14:
        size-=2
        lines=wrap(value,width,size,bold,draw.scale)
    boxes=[]
    for row,line in enumerate(lines):
        cjk=any(ord(x)>0x2e80 for x in line)
        position=(x,y+row*(size+5))
        draw.text(position,line,size,bold=bold,cjk=cjk,fill=color,anchor="lt")
        if measure:
            boxes.append(draw.text_box(position,line,size,bold,cjk))
    tolerance=1/draw.scale if draw.scale>1 else 0
    return {"lines":len(lines),"inside":len(lines)<=maximum and all(
        a>=x-tolerance and b>=0 and c<=x+width+tolerance and e<H-25 for a,b,c,e in boxes),
        "boxes":[list(box) for box in boxes],"visible":list(lines) if measure else []}

def draw_template_art(d, art, index, phase, title, colors, measure):
    accent,ink,secondary,structure,panel=colors
    layout=art.get("layout")
    fields=art.get("fields",{})
    zh=art.get("locale")!="en"
    if layout=="steps":
        d.line((501,207,710,207),fill=structure,width=2)
        labels=("输入","操作","结果") if zh else ("INPUT","ACTION","RESULT")
        for i,label in enumerate(labels):
            x=502+i*86
            emphasis=i==index
            d.rounded_rectangle((x-14,186,x+48,230),radius=10,outline=accent if emphasis else structure,fill=panel)
            d.text((x-3,200),label,12,bold=emphasis,cjk=zh,fill=ink)
        return []
    if layout=="comparison":
        labels=("变化前","变化后") if zh else ("BEFORE","AFTER")
        rows=[]
        for i,(label,key) in enumerate(zip(labels,("before","after"))):
            y=126+i*72
            active=index==(0 if i==0 else 2)
            d.rounded_rectangle((487,y,724,y+60),radius=10,outline=accent if active else structure,fill=panel)
            d.text((503,y+8),label,12,bold=True,cjk=zh,fill=secondary)
            rows.append(typeblock(d,fields[key],503,y+28,200,14,ink,False,2,measure))
        return rows
    if layout=="metric":
        if index==0:
            for y,length in ((153,86),(184,148),(215,114)):
                d.rounded_rectangle((494,y,494+length,y+9),radius=4,fill=structure)
            return []
        d.line((496,243,719,243),fill=accent,width=3)
        return [typeblock(d,fields["metric"],496,136,224,45,ink,True,2,measure)]
    if layout=="title":
        radius=46+min(12,phase*4) if index==0 else 58
        d.ellipse((606-radius,205-radius,606+radius,205+radius),outline=accent,width=3)
        if index==0:
            d.ellipse((592,191,620,219),fill=accent)
            return []
        mark=title[0]
        cjk=ord(mark)>0x2e80
        d.text((606,206),mark,40,bold=True,cjk=cjk,anchor="mm",fill=ink)
        return []
    return None

def draw_frame(manifest, frame, measure=True, previous_artwork=None):
    image, stats=draw_shot_frame(manifest,frame,measure)
    fps=manifest["fps"]
    shot=next(s for s in manifest["shots"] if s["id"]==stats["shot"])
    first=shot["start"]*fps
    boundary_frames=math.ceil(fps/4)
    distance=frame-first
    if first and distance<boundary_frames:
        bounds=tuple(round(value*image.width/W) for value in GRAPHICS)
        if previous_artwork is None or previous_artwork[0]!=first:
            previous,_=draw_shot_frame(manifest,first-1,False)
            source=previous.crop(bounds)
            if previous_artwork is not None:
                previous_artwork[:]=[first,source]
        else:
            source=previous_artwork[1]
        weight=(distance+1)/(boundary_frames+1)
        # Keep both text columns out of the dissolve so old and new words never overlap.
        artwork=Image.blend(source,image.crop(bounds),weight)
        image.paste(artwork,bounds)
        stats["dissolve"]=round(weight,4)
    if measure:
        stats["pixel_sha"]=hashlib.sha256(image.tobytes()).hexdigest()
    return image,stats

def draw_shot_frame(manifest, frame, measure):
    fps=manifest["fps"]
    t=frame/fps
    shot=next(s for s in manifest["shots"] if s["start"]<=t<s["end"])
    second=min(shot["end"]-1, math.floor(t))
    idx=second-shot["start"]
    current=shot["slices"][idx]
    following=shot["slices"][min(idx+1,len(shot["slices"])-1)]
    weight=t-second
    # Shared geometry follows an interpolation kernel across each second boundary.
    offset=current["offset"]*(1-weight)+following["offset"]*weight
    energy=current["emphasis"]*(1-weight)+following["emphasis"]*weight
    bg,accent,ink=manifest["palette"]
    art=manifest.get("templateVisual",{})
    lyrics=art.get("layout")=="lyrics"
    shot_index=manifest["shots"].index(shot)
    metric_primary=art.get("layout")=="metric" and shot_index==1
    title_copy=manifest["title"] if metric_primary else shot["title"]
    detail_copy="" if metric_primary else shot["detail"]
    caption_copy="" if metric_primary else current["caption"]
    minimal=manifest.get("styleId")=="minimal-product"
    if minimal:
        accent={
            "#AD9DFF":"#5647A5", "#65E2BF":"#137E66",
            "#FFA478":"#AA4D32", "#83C0FF":"#1859AB",
        }.get(accent,"#3A5275")
        bg,ink,secondary,structure="#F4F5F7","#191B1F","#454B56","#A8ADB8"
    else:
        secondary,structure="#DADCEA","#7E81A1"
    canvas=Image.new("RGB",dimensions(manifest),bg)
    d=Canvas(canvas)
    if minimal:
        d.rounded_rectangle((466,88,745,322),radius=20,fill="#FFFFFF",outline="#E1E3E9")
        d.line((58,79,94,79),fill=accent,width=2)
        title=typeblock(d,title_copy,58,109,390,49,ink,True,2,measure)
        detail=typeblock(d,detail_copy,59,234,366,26 if lyrics else 20,secondary,lyrics,3,measure)
        caption=typeblock(d,caption_copy,59,338,384,18,ink,False,2,measure)
    else:
        d.rectangle((22,22,W-23,H-23),outline="#4E556A")
        d.line((37,59,W-38,59),fill="#52576D")
        d.ellipse((38,40,47,49),fill=accent)
        d.text((56,37),"PIXELOOP",15,fill=ink,bold=True)
        d.text((W-140,38),f"{shot['id'].replace('shot-', 'SCENE ')}",12,fill="#C7C9D8")
        title=typeblock(d,title_copy,48,111,405,48,ink,True,2,measure)
        detail=typeblock(d,detail_copy,50,232,387,26 if lyrics else 19,secondary,lyrics,3,measure)
        caption=typeblock(d,caption_copy,50,336,390,19,ink,False,2,measure)
    center=610+offset*.6
    stats={"shot":shot["id"],"second":second,"title":title,"detail":detail,
           "caption":caption,"center":[round(center,2),209],"motif":shot["motif"]}
    phase=(t-shot["start"])*1.7
    art_text=draw_template_art(d,art,shot_index,phase,manifest["title"],
        (accent,ink,secondary,structure,"#FFFFFF" if minimal else bg),measure)
    if art_text is not None:
        stats["art_text"]=art_text
    elif not minimal:
        for y in range(92,316,18):
            d.line((470,y,727,y),fill="#3D435B")
        for x in range(476,730,18):
            d.line((x,87,x,322),fill="#3D435B")
    motif=shot["motif"] if art_text is None else None
    if motif=="orbit":
        for rad in (47,73,98):
            d.ellipse((center-rad,209-rad,center+rad,209+rad),outline=structure,width=1)
        rad=55+energy*.34
        x,y=center+rad*math.cos(phase),209+rad*math.sin(phase)
        d.ellipse((x-12,y-12,x+12,y+12),fill=accent)
        d.ellipse((center-18,191,center+18,227),outline=ink,width=2)
    elif motif=="bars":
        for i in range(6):
            x=center-88+i*30
            h=42+(energy/1.7)*(1+math.sin(phase+i))
            d.rounded_rectangle((x,285-h,x+18,285),radius=6,fill=accent if i%2 else ("#CBD0DA" if minimal else "#787FA6"))
    elif motif=="signal":
        points=[(center-106+i*8,209+energy*.85*math.sin(phase+i*.37)) for i in range(27)]
        d.line(points,fill=accent,width=4,joint="curve")
        for x,y in points[::6]:
            d.ellipse((x-4,y-4,x+4,y+4),fill=ink)
    elif motif=="grid":
        for i in range(16):
            x=center-73+(i%4)*42
            y=135+(i//4)*42
            r=(9+energy*.15) if (i+int(phase))%4==0 else 6
            d.ellipse((x-r,y-r,x+r,y+r),fill=accent if i%2 else ("#CBD0DA" if minimal else "#787FA6"))
    d.line((48,392,W-48,392),fill="#CBD0DA" if minimal else "#585C78",width=2)
    d.line((48,392,48+(W-96)*(frame+1)/(fps*manifest["duration"]),392),fill=accent,width=2)
    return canvas,stats

def evidence(manifest, request):
    frames=sorted(set(request["frames"]))
    preview=request.get("poster")
    results=[]
    previous_artwork=[None,None]
    for i in frames:
        image,meta=draw_frame(manifest,i,previous_artwork=previous_artwork)
        if preview and i==frames[len(frames)//2]:
            image.save(preview)
        results.append({"frame":i,**meta})
    violations=[]
    for row in results:
        for field in ("title","detail","caption"):
            if not row[field]["inside"]:
                violations.append({"id":field+"_layout","frame":row["frame"],"boxes":row[field]["boxes"]})
        for block in row.get("art_text",[]):
            if not block["inside"]:
                violations.append({"id":"template_art_layout","frame":row["frame"],"boxes":block["boxes"]})
    for a,b in zip(results,results[1:]):
        if b["frame"]==a["frame"]+1 and a["shot"]==b["shot"] and math.dist(a["center"],b["center"])>5:
            violations.append({"id":"motion_jump","frame":b["frame"],"observed":b["center"]})
    return {"frames":results,"violations":violations}

def soundtrack(args, length):
    out=Path(args["wav"])
    if args["audio_path"]:
        command=[args["ffmpeg"],"-v","error","-y","-i",args["audio_path"],"-map","0:a:0","-vn",
                 "-ar",str(RATE),"-ac","1","-af","apad", "-t",str(length),str(out)]
        subprocess.run(command,check=True,capture_output=True)
    else:
        notes=[110,165,130.81,196,146.83,220,98,146.83]
        samples=array("h")
        half=RATE//2
        for i in range(length*RATE):
            offset=(i%half)/RATE
            freq=notes[(i//half)%len(notes)]
            env=min(1,offset*90)*math.exp(-offset*8)*min(1,(.5-offset)*50)
            samples.append(int(5200*env*(math.sin(2*math.pi*freq*offset)+.17*math.sin(4*math.pi*freq*offset))))
        with wave.open(str(out),"wb") as output:
            output.setparams((1,2,RATE,0,"NONE",""))
            output.writeframes(samples.tobytes())

def encode(manifest,args):
    fps,duration=manifest["fps"],manifest["duration"]
    width,height=dimensions(manifest)
    params=[args["ffmpeg"],"-v","error","-y","-f","rawvideo","-pixel_format","rgb24","-video_size",f"{width}x{height}",
            "-framerate",str(fps),"-i","pipe:0"]
    audio=manifest["soundtrack"]!="none"
    if audio:
        soundtrack(args,duration)
        params+=["-i",args["wav"],"-c:a","aac","-b:a","140k"]
    params+=["-threads","2","-c:v","libx264","-preset","fast","-pix_fmt","yuv420p","-crf",str(args["crf"]),
             "-movflags","+faststart","-t",str(duration),args["output"]]
    with TemporaryFile() as stderr, subprocess.Popen(params,stdin=subprocess.PIPE,stderr=stderr) as p:
        try:
            previous_artwork=[None,None]
            for i in range(fps*duration):
                image,_=draw_frame(manifest,i,measure=False,previous_artwork=previous_artwork)
                if i==0:
                    image.save(args["poster"])
                p.stdin.write(image.tobytes())
        except BrokenPipeError:
            pass
        finally:
            p.stdin.close()
        if p.wait()!=0:
            stderr.seek(0)
            raise RuntimeError(stderr.read().decode())
    return {"width":width,"height":height,"frames":fps*duration,"fps":fps,"audio":audio}

if __name__=="__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("request",type=Path)
    request=json.loads(cli.parse_args().request.read_text())
    if request["operation"]=="evidence":
        result=evidence(request["manifest"],request)
    else:
        result=encode(request["manifest"],request)
    print(json.dumps(result,ensure_ascii=False))
