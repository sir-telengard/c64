# Telengard graphics extraction

## Scope and source

This is static recovery from the user-supplied `Telengard_1983_Avalon_Hill.d64`.
Disk SHA-256: `7eaf1173afb8a172c613f4ba9d5a0c9ee3bed42cabfa475b95aac0f962edab97`.
The extraction executes neither BASIC nor machine code.

`inspect_disk.py` validates linked disk-sector chains and BASIC line pointers;
`extract_assets.py` then reads the loader's numeric DATA in its original order.
There are 180 helper bytes, two run-length-compressed sprite blocks, 64 sprite
attribute bytes, and 250 music-sequence bytes. Each zero in the compressed
blocks introduces a zero run whose length is the following DATA value; `-1`
ends the block. Both decompressed sprite blocks are exactly 1024 bytes.

The character ROM itself is not on this disk: loader SYS 38914 copies the first
2048 bytes from the C64 ROM's `$D000` window to writable `$C800` RAM. For the
browser bitmap renderer these 2048 font bytes were obtained from the VICE
project's carrier:

https://raw.githubusercontent.com/VICE-Team/svn-mirror/main/vice/data/C64/chargen-901225-01.bin

Carrier size: 4096; SHA-256:
`fd0d53b8480e86163ac98998976c72cc58d5dd8eb824ed7b829774e74213b420`.
Only the first 2048 font bytes are included in the runtime asset. No BASIC,
KERNAL, drive ROM, or CPU emulator is included.

## Memory layout needed by the native browser renderer

| Address | Bytes | Meaning |
| --- | ---: | --- |
| `$0400` / 1024 | 1024 | First sixteen monster sprite bitmaps, outside active VIC bank |
| `$9600` / 38400 | 250 | Music-sequence data |
| `$9800` / 38912 | 180 | Original machine-code screen helpers; analysis only |
| `$9BC0` / 39872 | 64 | Thirty-two pairs of sprite flags/color |
| `$C000` / 49152 | 1000 | 40-column by 25-row character screen |
| `$C3F8` / 50168 | 8 | Hardware sprite pointers |
| `$C400` / 50176 | 1024 | Sixteen resident sprites (first slot is copy destination) |
| `$C800` / 51200 | 2048 | 256 glyphs, eight bytes per 8-by-8 glyph |
| `$CD08` / 52488 | 24 | Patched glyphs 161–163: walls and doors |
| `$D800` / 55296 | 1000 | Per-character foreground color (low nibble) |

Screen `SC` is defined as 49151 in BASIC so that many drawing offsets are
one-based. The actual first screen cell is 49152. The left dungeon view occupies
columns 0–21 and rows 0–19. Stats are drawn at columns 23 onward. The bottom five
rows are the event and prompt area. A glyph row uses bit 7 for its left pixel.
Use glyph data from writable memory, including inverse glyphs and dynamic patches;
do not replace glyph indices 161–163 with generic Unicode line characters.

## Screen helpers

These effects follow the recovered 180-byte helper. Ghidra's static 6502 import
is retained in `screen-helpers-disassembly.txt`; it does not run the program.

| SYS entry | Browser replacement |
| --- | --- |
| 38914 / `$9802` | Initialize display: font copy, VIC bank `$C000`, `$D018=3`, KERNAL screen-page variable `$0288=$C0`. |
| 38991 / `$984F` | Fill `$C320`–`$C3E7` with screen-code 32: all forty columns of rows 20–24. |
| 39004 / `$985C` | Fill columns 0–21 of rows 0–19 with screen-code 32. |
| 39043 / `$9883` | Fill the matching left-pane region of color RAM with color 9. |
| 39082 / `$98AA` | Original IRQ patch: update jiffy clock, suppress RUN/STOP flag, continue ROM keyboard IRQ. Browser input does not require an IRQ implementation. |

The clear-left loop writes offsets 1–22 relative to a pointer initially `$BFFF`,
then adds forty and repeats twenty times. This proves the inclusive column 0–21
boundary; clearing 23 columns would damage the stats separator.

## Sprite reconstruction

Sprite definitions use 63 bitmap bytes plus one padding byte (24 by 21 pixels).
For active slot `s`, its address is `49152 + memory[50168+s]*64`.
The original `33100` routine copies low-memory monster sprites to resident slot
16, then updates a pointer. Sprite metadata flags are bit 2 multicolor, bit 1
double width, and bit 0 double height. The helper manipulates the matching bits
in `$D01C`, `$D01D`, and `$D017`; respect current registers for animated effects.

Coordinates in VIC registers include the display origin: canvas x is the
9-bit VIC x coordinate minus 24, canvas y is VIC y minus 50. `$D010` supplies
each x high bit. Registers `$D027+s` select each sprite's private color.
For multicolor bit pairs, 00 is transparent, 01 uses `$D025`, 10 uses the sprite's
private color, and 11 uses `$D026`. Each pair is two pixels wide. The game
usually sets the shared colors to yellow (7) and brown (9).

The player uses resident pointer 31. Monsters 1–16 use low source indices 0–15;
monsters 17–20 use resident indices 17–20 because index 16 is the copy buffer.
Subsequent resident assets include the inn, vertical passage, staircase,
fountain, throne, altar, dragon breath, gold pile, gems, and chest. Names in
`assets.json` are analyst labels based on the BASIC call sites. Index 22 is used
by the upward-passage animation and is labeled `vertical-passage` rather than
claiming a more specific classification of the pixels.

`assets.json` is `{format, source_disk_sha256, segments, palette, font, screen,
sprites, helpers}`. Each segment has `{address, bytes, sha256, source}`. Load
segments into a browser-owned byte array, then implement display and sound
operations in JavaScript. The palette is a conventional C64 approximation;
hardware monitor/PAL color fidelity has not been measured. Sound sequencing is
recovered, but the SID's analog output is not reproduced by this asset extraction.
