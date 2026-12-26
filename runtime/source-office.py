"""Extract visible text and tables from Office Open XML without running Office or macros."""
import json
import re
import sys
import xml.etree.ElementTree as xml
import zipfile

PRESENTATION = "http://schemas.openxmlformats.org/presentationml/2006/main"
WORD = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
DRAWING = "http://schemas.openxmlformats.org/drawingml/2006/main"
REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"


def member(book, name):
    info = book.getinfo(name)
    if info.file_size > 8 * 1024 * 1024:
        raise ValueError("Office XML entry exceeds 8 MB")
    return xml.fromstring(book.read(info))


def words(element, namespace):
    return "".join(part.text or "" for part in element.iter(f"{{{namespace}}}t"))


def slides(book):
    manifest = member(book, "ppt/presentation.xml")
    rels = member(book, "ppt/_rels/presentation.xml.rels")
    targets = {}
    for rel in rels:
        target = rel.get("Target", "")
        match = re.fullmatch(r"/?ppt/slides/(slide\d+\.xml)|slides/(slide\d+\.xml)", target)
        if match and rel.get("TargetMode") != "External":
            targets[rel.get("Id")] = "ppt/slides/" + (match[1] or match[2])
    ids = manifest.find(f"{{{PRESENTATION}}}sldIdLst")
    if ids is None:
        return []
    total = len(ids)
    result = []
    for index, item in enumerate(list(ids)[:80], 1):
        file = targets.get(item.get(f"{{{REL}}}id"))
        if not file:
            raise ValueError("Invalid presentation slide reference")
        slide = member(book, file)
        text = "\n".join(words(p, DRAWING) for p in slide.iter(f"{{{DRAWING}}}p"))
        result.append({"label":f"第 {index} 张幻灯片","text":text[:12000]})
    return {"units":result,"pageCount":total}


def word(book):
    body = member(book, "word/document.xml").find(f"{{{WORD}}}body")
    if body is None:
        return {"units":[],"pageCount":0}
    blocks = []
    for child in body:
        if child.tag == f"{{{WORD}}}p":
            value = words(child, WORD)
        elif child.tag == f"{{{WORD}}}tbl":
            rows = child.findall(f"{{{WORD}}}tr")
            value = "\n".join(" | ".join(words(cell, WORD) for cell in row.findall(f"{{{WORD}}}tc")) for row in rows)
        else:
            continue
        if value.strip():
            blocks.append(value)
    units=[{"label":f"原文块 {index}","text":value[:12000]} for index,value in enumerate(blocks[:80],1)]
    return {"units":units,"pageCount":len(blocks)}


with zipfile.ZipFile(sys.argv[2]) as archive:
    result = slides(archive) if sys.argv[1] == ".pptx" else word(archive)
    print(json.dumps(result))
