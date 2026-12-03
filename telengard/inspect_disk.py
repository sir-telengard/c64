"""Extract the supplied disk and decode BASIC V2 for reconstruction research.

Read-only source disk; outputs are outside the explicit published asset list.
Control/graphics bytes stay explicit as {XX}. No game code is executed.
"""
from pathlib import Path
import hashlib
import json

ROOT = Path(__file__).resolve().parent
OUT = ROOT / 'research'
TRACKS = [21]*17 + [19]*7 + [18]*6 + [17]*5
TOKENS = ('END FOR NEXT DATA INPUT# INPUT DIM READ LET GOTO RUN IF RESTORE GOSUB RETURN REM '
          'STOP ON WAIT LOAD SAVE VERIFY DEF POKE PRINT# PRINT CONT LIST CLR CMD SYS OPEN CLOSE GET NEW '
          'TAB( TO FN SPC( THEN NOT STEP + - * / ^ AND OR > = < SGN INT ABS USR FRE POS SQR RND '
          'LOG EXP COS SIN TAN ATN PEEK LEN STR$ VAL ASC CHR$ LEFT$ RIGHT$ MID$ GO').split()

def decode(payload):
    load = int.from_bytes(payload[:2], 'little')
    position, lines, seen = 2, [], set()
    while position + 2 <= len(payload):
        pointer = int.from_bytes(payload[position:position+2], 'little')
        if not pointer:
            return lines, position + 2
        if position in seen or position + 4 >= len(payload):
            raise ValueError('Invalid BASIC line chain')
        seen.add(position)
        number = int.from_bytes(payload[position+2:position+4], 'little')
        end = payload.index(0, position+4)
        text, quoted, remark, data = [], False, False, False
        for byte in payload[position+4:end]:
            if byte == 34 and not remark:
                quoted = not quoted
            if byte == 58 and not quoted:
                data = False
            if not quoted and not remark and not data and 128 <= byte < 128+len(TOKENS):
                token = TOKENS[byte-128]
                text.append(token)
                remark = token == 'REM'
                data = token == 'DATA'
            else:
                text.append(chr(byte) if 32 <= byte <= 126 else '{%02X}' % byte)
        next_position = pointer - load + 2
        if next_position != end + 1:
            raise ValueError(f'Line {number}: pointer/terminator mismatch')
        lines.append({'line': number, 'address': load+position-2, 'text': ''.join(text)})
        position = next_position
    raise ValueError('Missing BASIC end marker')

def main():
    image = ROOT / 'Telengard_1983_Avalon_Hill.d64'
    disk = image.read_bytes()
    assert len(disk) == 174848
    OUT.mkdir(exist_ok=True)
    def sector(track, number):
        assert 1 <= track <= 35 and 0 <= number < TRACKS[track-1]
        offset = (sum(TRACKS[:track-1])+number)*256
        return disk[offset:offset+256]
    def chain(track, number):
        parts, seen = [], set()
        while track:
            assert (track, number) not in seen, 'Cyclic disk chain'
            seen.add((track, number))
            block = sector(track, number)
            parts.append(block[2:block[1]+1] if not block[0] else block[2:])
            track, number = block[:2]
        return b''.join(parts)
    entries, seen = [], set()
    track, number = 18, 1
    while track:
        assert (track, number) not in seen
        seen.add((track, number))
        block = sector(track, number)
        for slot in range(8):
            entry = block[slot*32:(slot+1)*32]
            if not entry[2]:
                continue
            name = entry[5:21].rstrip(b'\xa0').decode('ascii')
            payload = chain(*entry[3:5])
            target = OUT / (name.replace(' ', '_') + ('.prg' if entry[2]&7 == 2 else '.seq'))
            target.write_bytes(payload)
            item = dict(name=name, bytes=len(payload), sha256=hashlib.sha256(payload).hexdigest(), file=target.name)
            if entry[2]&7 == 2:
                lines, consumed = decode(payload)
                target.with_suffix('.bas').write_text('\n'.join(f"{x['line']} {x['text']}" for x in lines)+'\n', encoding='utf-8')
                target.with_suffix('.json').write_text(json.dumps(lines, indent=2), encoding='utf-8')
                if name == 'DISK TELENGARD':
                    (ROOT/'game.json').write_text(json.dumps([{'line': line['line'], 'text': line['text']} for line in lines], separators=(',', ':')), encoding='utf-8')
                item.update(load_address=int.from_bytes(payload[:2], 'little'), basic_lines=len(lines), trailing_bytes=len(payload)-consumed)
            entries.append(item)
        track, number = block[:2]
    manifest = dict(disk_sha256=hashlib.sha256(disk).hexdigest(), entries=entries)
    (OUT/'inventory.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
    print(json.dumps(manifest, indent=2))

if __name__ == '__main__':
    main()
