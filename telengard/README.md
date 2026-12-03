# Native Telengard

`LOAD"TELENGARD",8,1` starts the game inside the homepage's existing monitor.
`/telengard/` redirects to the same in-monitor launch. Escape returns to BASIC.
The original game uses W/X/A/D for movement; arrow keys are aliases. F1 stores
the character at the dungeon command prompt and keeps the current game open. R at
the title reads a named stored character. Browser storage is local to the origin;
Export/Import backs up those original sequential character records as JSON.
Pause, mute, and touch buttons are browser conveniences around the game.

## Reconstruction and evidence

The supplied disk SHA-256 is
`7eaf1173afb8a172c613f4ba9d5a0c9ee3bed42cabfa475b95aac0f962edab97`.
REA's `open_binary` rejects the D64 container as an unsupported format. Following
the REA skill's staged reconstruction workflow, `inspect_disk.py` instead walks
the disk's sector chains, validates BASIC line pointers, extracts all six files,
and detokenizes the three programs. It retains byte identities in
`research/inventory.json`; no original disk bytes are modified.

The main game identifies itself as Telengard/64 V4.18: 925 BASIC lines and 2554
parsed statements. `game.json` contains those recovered lines. `basic-runtime.js`
executes their rules as asynchronous JavaScript operations. It implements the
BASIC language constructs used by this game, not a 6510 CPU or a general C64
emulator. No emulated machine boots, disk mounts, runtime emulator downloads,
KERNAL ROM, or BASIC ROM are involved.

`extract_assets.py` decodes the loader's graphics and music DATA. Static Ghidra
6502 disassembly established the behavior of the four screen helpers. The host
replaces them with direct drawing-buffer operations. See
`research/graphics-notes.md` and `research/screen-helpers-disassembly.txt` for
addresses, hashes, graphics sources, and static-analysis limits. The bitmap font
carrier is documented there; only the required 2 KB of glyph data ships.

`host.js` supplies a 40x25 text buffer, writable glyphs, original sprite pixels,
PETSCII control handling, keyboard polling, and sequential character records.
The address-indexed buffer is a compatibility interface for the original game's
POKE/PEEK calls; no CPU instructions run. `telengard.js` connects that host to
the existing monitor, keyboard/touch controls, browser storage, and Web Audio.

## Reproduction

Run `python telengard/inspect_disk.py` to recover the supplied disk again.
To regenerate graphics, obtain the exact font carrier identified in the graphics
notes at `telengard/research/chargen-901225-01.bin`, then run
`python telengard/extract_assets.py`. The extractor validates its hash.
Runtime `game.json` and `assets.json` are checked in, so production builds do
not depend on Python, Ghidra, network downloads, or the research outputs.

`node build-assets.cjs` prepares the explicit public asset list. The D64,
extraction scripts, research material, and tests are not in the public output.

## Validation and remaining fidelity limits

Run `node --test tests/*.test.cjs`. Game tests execute the recovered program
against the real native host with accelerated clocks and controlled randomness:
character creation, starting stairway/map/stats/sprites, F1 save/read round trip,
missing files, combat XP, all 36 spell routes, spell costs, seven special rooms,
inn recovery, death, input cancellation, and returning to BASIC. Existing GEOS
and mobile tests remain in the same suite. The rendered native dungeon bitmap
was inspected locally. Browser layout, live keyboard interaction, and audio
have not been verified in a browser in this session because the available
Windows browser control was blocked by URL-policy support limitations.

This is not a claim of cycle-accurate equivalence. Arithmetic rounds to a
32-significant-bit C64-sized float, but exact Commodore ROM arithmetic and its
transcendental routines have not been compared against hardware. Dungeon
coordinates can therefore differ at rounding boundaries. Browser randomness
does not reproduce Commodore RND sequences. Timing uses asynchronous browser
tasks rather than original machine speed. The original 400-poll input loops
are paced over a five-second response window, as specified in the Avalon Hill
manual (section 1.4/1.51, https://c64sets.com/telengard/TelengardManual.pdf).
Pause freezes the game clock and input deadlines; hiding the tab also pauses.
The original save routine's final RUN is replaced with a return to the dungeon
or inn prompt, so F1 saves without restarting. The sound uses
approximate oscillator waveforms, without exact SID noise, envelopes, or filters.
Sprite collision/priority hardware is not modeled; the game uses its original
BASIC rules for encounters and movement. The original rules are all present,
but the tests do not exhaust every possible branch or extended playthrough.
