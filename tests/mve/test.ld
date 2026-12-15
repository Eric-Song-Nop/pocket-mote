ENTRY(reset)
MEMORY {
  TEXT (rx) : ORIGIN = 0, LENGTH = 512K
  SRAM (rw) : ORIGIN = 0x31000000, LENGTH = 4M
}
SECTIONS {
 .text : { KEEP(*(.vectors)) *(.text*) *(.rodata*) } > TEXT
 .ARM.exidx : { *(.ARM.exidx*) } > TEXT
 .data : { *(.data*) } > SRAM
 .bss (NOLOAD) : { *(.bss*) *(COMMON) } > SRAM
 end = .;
}
