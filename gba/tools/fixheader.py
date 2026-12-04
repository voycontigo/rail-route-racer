#!/usr/bin/env python3
"""Sets the GBA ROM header checksum (0xBD) and pads the ROM."""
import sys
p = sys.argv[1]
rom = bytearray(open(p, "rb").read())
chk = 0
for i in range(0xA0, 0xBD):
    chk = (chk - rom[i]) & 0xFF
rom[0xBD] = (chk - 0x19) & 0xFF
while len(rom) % 256:
    rom.append(0)
open(p, "wb").write(rom)
print(f"{p}: {len(rom)} bytes, header checksum {rom[0xBD]:02X}")
