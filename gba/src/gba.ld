OUTPUT_FORMAT("elf32-littlearm")
OUTPUT_ARCH(arm)
ENTRY(_start)
MEMORY {
  rom   : ORIGIN = 0x08000000, LENGTH = 32M
  iwram : ORIGIN = 0x03000000, LENGTH = 31K
  ewram : ORIGIN = 0x02000000, LENGTH = 256K
}
SECTIONS {
  .text : {
    KEEP(*(.crt0))
    *(.text .text.*)
    *(.rodata .rodata.*)
    . = ALIGN(4);
  } > rom
  .ARM.exidx : { *(.ARM.exidx*) } > rom
  __data_lma = ALIGN(4);
  .data : AT(__data_lma) {
    __data_start = .;
    *(.iwram .iwram.*)
    *(.data .data.*)
    . = ALIGN(4);
    __data_end = .;
  } > iwram
  .bss (NOLOAD) : {
    __bss_start = .;
    *(.bss .bss.* COMMON)
    . = ALIGN(4);
    __bss_end = .;
  } > iwram
  .ewram_bss (NOLOAD) : {
    __ewram_bss_start = .;
    *(.ewram .ewram.*)
    . = ALIGN(4);
    __ewram_bss_end = .;
  } > ewram
  /DISCARD/ : { *(.comment) *(.ARM.attributes) }
}
