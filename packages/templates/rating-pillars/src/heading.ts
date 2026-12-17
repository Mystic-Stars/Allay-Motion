import type { FontStyle } from '@allay/template-sdk';

// 自制方头字。窄孔、边角缺口与字面宽度分别控制，不改变两排字的排版。
const letters: Record<string, readonly string[]> = {
  P: ['1111111', '1111111', '1110111', '1110111', '1111111', '1110000', '1110000'],
  A: ['1111111', '1111111', '1110111', '1110111', '1111111', '1110111', '1110111'],
  R: ['1111111', '1111111', '1110111', '1111111', '1111110', '1110111', '1110111'],
  S: ['1111111', '1111111', '1110000', '1111111', '0000111', '1111111', '1111111'],
  I: ['11', '11', '11', '11', '11', '11', '11'],
  T: ['1111111', '1111111', '0011100', '0011100', '0011100', '0011100', '0011100'],
  E: ['1111111', '1111111', '1110000', '1111111', '1110000', '1111111', '1111111'],
  C: ['01111111', '11111111', '11100000', '11100000', '11100000', '11100000', '11111111', '01111111'],
  L: ['1110000', '1110000', '1110000', '1110000', '1110000', '1110000', '1111111', '1111111'],
  W: ['111000111', '111000111', '111000111', '111010111', '111111111', '111111111', '111101111', '111000111'],
};

export function titleInk(label: string, index: number, second: boolean, font: FontStyle) {
  if (label !== (second ? 'CLAW' : 'PARASITE') || font.family !== 'embedded:default' || !font.bold
    || font.italic || font.underline || font.strikethrough || font.outline || font.shadow) return null;
  const rows = letters[label[index]!]!;
  return { width: rows[0]!.length, height: rows.length, data: Uint8Array.from([...rows.join('')], pixel => Number(pixel)) };
}
