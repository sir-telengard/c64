"""Recover Telengard's loader DATA assets without executing 6502 code.

Run inspect_disk.py first. The graphics/font output is the only runtime asset;
the original PRGs, analysis font carrier, and helper machine code stay research.
"""
from pathlib import Path
import hashlib
import json
import re

ROOT = Path(__file__).resolve().parent
RESEARCH = ROOT / 'research'
FONT_URL = 'https://raw.githubusercontent.com/VICE-Team/svn-mirror/main/vice/data/C64/chargen-901225-01.bin'
PALETTE = ['#000000', '#ffffff', '#880000', '#aaffee', '#cc44cc', '#00cc55',
           '#0000aa', '#eeee77', '#dd8855', '#664400', '#ff7777', '#333333',
           '#777777', '#aaff66', '#0088ff', '#bbbbbb']

def sha(data):
    return hashlib.sha256(data).hexdigest()

def extract():
    listing = json.loads((RESEARCH / 'D-TELENGARD.json').read_text())
    stream = []
    for line in listing:
        match = re.match(r'DATA\s*(.*)', line['text'])
        if match:
            stream.extend(int(item.strip()) for item in match[1].split(','))
    pointer = 0

    def fixed(length):
        nonlocal pointer
        result = bytes(stream[pointer:pointer+length])
        pointer += length
        assert len(result) == length
        return result

    def rle():
        nonlocal pointer
        result = bytearray()
        while True:
            value = stream[pointer]
            pointer += 1
            if value == -1:
                return bytes(result)
            if value:
                result.append(value)
            else:
                count = stream[pointer]
                pointer += 1
                result.extend(bytes(count))

    helper = fixed(180)
    low_sprites = rle()
    high_sprites = rle()
    metadata = fixed(64)
    music = fixed(250)
    assert pointer == len(stream), (pointer, len(stream))
    assert len(low_sprites) == 16*64, len(low_sprites)
    assert len(high_sprites) == 16*64, len(high_sprites)
    (RESEARCH/'screen-helpers-9800.bin').write_bytes(helper)

    font = (RESEARCH/'chargen-901225-01.bin').read_bytes()
    assert len(font) == 4096
    names = ['gnoll', 'kobold', 'skeleton', 'hobbit', 'zombie', 'orc', 'fighter',
             'mummy', 'elf', 'ghoul', 'dwarf', 'troll', 'wraith', 'ogre', 'minotaur',
             'giant', 'blank', 'specter', 'vampire', 'demon', 'dragon', 'inn',
             'vertical-passage', 'staircase', 'fountain', 'throne', 'altar', 'dragon-fire',
             'treasure-pile', 'treasure-gems', 'treasure-chest', 'player']
    sprites = []
    for index, name in enumerate(names):
        flags, color = metadata[index*2:index*2+2]
        address = 1024+index*64 if index < 16 else 50176+(index-16)*64
        sprites.append(dict(index=index, name=name, address=address, flags=flags,
                            color=color, multicolor=bool(flags&4),
                            expand_x=bool(flags&2), expand_y=bool(flags&1)))

    def segment(address, data, source):
        return dict(address=address, bytes=list(data), sha256=sha(data), source=source)

    result = {
        'format': 'telengard-native-assets-v1',
        'source_disk_sha256': json.loads((RESEARCH/'inventory.json').read_text())['disk_sha256'],
        'segments': [
            segment(1024, low_sprites, 'D-TELENGARD lines 10000–11150'),
            segment(50176, high_sprites, 'D-TELENGARD lines 20000–21040'),
            segment(39872, metadata, 'D-TELENGARD lines 30000–30020'),
            segment(38400, music, 'D-TELENGARD lines 50000–50270'),
            segment(51200, font[:2048], 'C64 character ROM first 2048 bytes; '+FONT_URL),
        ],
        'palette': PALETTE,
        'font': {'source_url': FONT_URL, 'carrier_bytes': len(font), 'carrier_sha256': sha(font),
                 'address': 51200, 'bytes': 2048, 'glyph_width': 8, 'glyph_height': 8},
        'screen': {'address': 49152, 'columns': 40, 'rows': 25,
                   'color_address': 55296, 'sprite_pointer_address': 50168,
                   'vic_bank_address': 49152, 'charset_address': 51200},
        'sprites': sprites,
        'helpers': [
            {'address': 38914, 'name': 'initialize-display', 'effect': 'Copy 2048 ROM character bytes to $C800, select VIC bank $C000 and charset $C800, set KERNAL screen page to $C0.'},
            {'address': 38991, 'name': 'clear-message-area', 'effect': 'Fill $C320–$C3E7 (screen rows 20–24) with screen-code 32.'},
            {'address': 39004, 'name': 'clear-dungeon-area', 'effect': 'Fill columns 0–21, rows 0–19 of screen $C000 with screen-code 32.'},
            {'address': 39043, 'name': 'color-dungeon-area', 'effect': 'Fill columns 0–21, rows 0–19 of color RAM $D800 with color 9 (brown).'},
            {'address': 39082, 'name': 'interrupt-without-run-stop', 'effect': 'Original IRQ patch calls $FFEA, sets zero-page $91 to $FF, then jumps to $EA34. Browser input does not need this hardware interrupt routine.'},
        ],
    }
    (ROOT/'assets.json').write_text(json.dumps(result, separators=(',', ':'))+'\n')
    print('Recovered: '+', '.join(f"${s['address']:04X}: {len(s['bytes'])} bytes" for s in result['segments']))
    print('Font SHA-256:', sha(font))
    return result

if __name__ == '__main__':
    extract()
