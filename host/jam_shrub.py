#!/usr/bin/env python3
"""Build a SHRUB template for the NI Maschine JAM, for Controller Editor to open.

usage: jam_shrub.py <MaschineJam.ncs (Controller Editor's workspace)> <out.ncmj>

Grid: top 4 rows synth (ch 1, rows a fourth apart from C3); bottom left 4x4 drums
(ch 10); bottom right 4x4 bass (ch 2). Scene 1-8: drum patterns (CC 15). Group A-H:
sequences 1-8 (CC 14). Touch strips: CC 16 17 18 19 74 71 70 7. Encoder: reverb.
Everything else that would send a message is switched off."""
import sys
import xml.etree.ElementTree as ET

COLS = "ABCDEFGH"
DRUMS = [[36, 38, 42, 46], [35, 40, 39, 37], [41, 47, 56, 49], [36, 38, 42, 46]]   # bottom row first
STRIPS = [16, 17, 18, 19, 74, 71, 70, 7]


def put(el, tag, value):
    child = el.find(tag)
    if child is None:
        child = ET.SubElement(el, tag)
    child.text = str(value)


def send(el, kind, number, channel, on=127, behaviour="gate"):
    """Make a control send a note or a CC, and nothing else."""
    for tag in ("disabled", "note", "controller", "polyat", "mcu-button"):
        for child in el.findall(tag):
            el.remove(child)
    put(el, kind, number)
    put(el, "channel", channel - 1)
    if el.tag == "button":
        put(el, "off", 0)
        put(el, "on", on)
        put(el, "behavior", behaviour)


def off(el):
    if el.find("disabled") is None:
        el.insert(0, ET.Element("disabled"))


def pad(column, row):
    """(note, channel) for a grid pad; column 0 = left, row 0 = top."""
    if row < 4:
        return 48 + column + 5 * (3 - row), 1
    up = 7 - row
    return (DRUMS[up][column], 10) if column < 4 else (36 + 4 * up + column - 4, 2)


def build(workspace):
    source = ET.parse(workspace).getroot().find("midi-map")
    source.set("name", "SHRUB")
    for tag in ("disableMatrixButtonPages", "disableIOLevelPages", "disableTouchstripPages"):
        if source.find(tag) is None:
            source.insert(0, ET.Element(tag))

    main = {e.get("id"): e for e in source.find("controls")}
    for name, el in main.items():
        if el.tag == "button":
            off(el)
    for n in range(8):
        send(main[f"BtnScene{n + 1}"], "controller", 15, 1, on=10 * (n + 1), behaviour="trigger")
        send(main[f"BtnGroup{COLS[n]}"], "controller", 14, 1, on=5 * (n + 1), behaviour="trigger")

    grid = {e.get("id"): e for e in source.find("scenePages").find("scene")}
    for column, letter in enumerate(COLS):
        for row in range(8):
            note, channel = pad(column, row)
            for suffix in ("", "IDX"):
                send(grid[f"Btn{letter}{row + 1}{suffix}"], "note", note, channel)

    strips = {e.get("id"): e for e in source.find("touchstripPages").find("page")}
    for letter, number in zip(COLS, STRIPS):
        off(strips[f"CapTst{letter}"])                      # touching a strip sends nothing
        for suffix in ("", "IDX"):
            send(strips[f"Tst{letter}{suffix}"], "controller", number, 1)

    level = {e.get("id"): e for e in source.find("iolevelPages").find("page")}
    send(level["EncBrowse"], "controller", 91, 1)
    off(level["PshBrowse"])
    off(level["CapBrowse"])

    root = ET.Element("ni-controller-midi-map", version="1")
    root.append(source)
    return ET.ElementTree(root)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    build(sys.argv[1]).write(sys.argv[2], xml_declaration=True, encoding="us-ascii")
    print("wrote", sys.argv[2])
