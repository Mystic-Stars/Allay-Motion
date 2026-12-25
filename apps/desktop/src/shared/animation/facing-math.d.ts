export interface FacingTable { from: number; step: number; turns: Float64Array; base: Float64Array }
export function facingTable(at: (t: number) => readonly [number, number], strength: (t: number) => number, from: number, to: number, unit: number, smooth: number, lead: number): FacingTable;
export function facingAt(table: FacingTable, t: number, strength: number): number;
