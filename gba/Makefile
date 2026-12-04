# Builds trenes.gba with the plain arm-none-eabi toolchain (no devkitPro needed).
CC      = arm-none-eabi-gcc
OBJCOPY = arm-none-eabi-objcopy
CFLAGS  = -mcpu=arm7tdmi -mthumb -mthumb-interwork -O2 -Wall -Wno-unused-function \
          -ffreestanding -fno-builtin -fno-strict-aliasing -Isrc -Ibuild
LDFLAGS = -mcpu=arm7tdmi -nostartfiles -nostdlib -T src/gba.ld -Wl,--gc-sections
SRC     = src/crt0.s src/main.c src/gen.c build/assets.c

all: trenes.gba

build/assets.c: tools/assets.py
	python3 tools/assets.py build

trenes.elf: $(SRC) src/*.h build/assets.c
	$(CC) $(CFLAGS) $(LDFLAGS) $(SRC) -lgcc -o $@

trenes.gba: trenes.elf tools/fixheader.py
	$(OBJCOPY) -O binary $< $@
	python3 tools/fixheader.py $@

# test build: L+R lays the solution (used by the emulator tests)
test: $(SRC) src/*.h build/assets.c
	$(CC) $(CFLAGS) -DAUTOSOLVE $(LDFLAGS) $(SRC) -lgcc -o trenes-test.elf
	$(OBJCOPY) -O binary trenes-test.elf trenes-test.gba
	python3 tools/fixheader.py trenes-test.gba

clean:
	rm -rf build trenes.elf trenes.gba trenes-test.elf trenes-test.gba
