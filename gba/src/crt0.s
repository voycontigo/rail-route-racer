@ Minimal GBA startup: ROM header, stacks, copy .data/.iwram, clear .bss, call main.
    .section .crt0, "ax"
    .global _start
    .arm
_start:
    b       rom_start
    .fill   156, 1, 0           @ logo area (filled by the header tool)
    .ascii  "TRENES\0\0\0\0\0\0"   @ title (12)
    .ascii  "TRNE"              @ game code
    .ascii  "VC"                @ maker code
    .byte   0x96, 0, 0
    .fill   7, 1, 0
    .byte   0                   @ version
    .byte   0                   @ header checksum (fixed by the header tool)
    .fill   2, 1, 0
rom_start:
    mov     r0, #0x12           @ IRQ mode
    msr     cpsr_c, r0
    ldr     sp, =0x03007FA0
    mov     r0, #0x1F           @ system mode
    msr     cpsr_c, r0
    ldr     sp, =0x03007F00

    ldr     r0, =__data_lma     @ copy initialised data to IWRAM
    ldr     r1, =__data_start
    ldr     r2, =__data_end
1:  cmp     r1, r2
    ldrlo   r3, [r0], #4
    strlo   r3, [r1], #4
    blo     1b

    ldr     r1, =__bss_start    @ clear .bss
    ldr     r2, =__bss_end
    mov     r3, #0
2:  cmp     r1, r2
    strlo   r3, [r1], #4
    blo     2b

    ldr     r1, =__ewram_bss_start
    ldr     r2, =__ewram_bss_end
3:  cmp     r1, r2
    strlo   r3, [r1], #4
    blo     3b

    ldr     r0, =main
    mov     lr, pc
    bx      r0
4:  b       4b
    .pool
