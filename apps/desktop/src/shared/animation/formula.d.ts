export const FORMULA_MAX: { readonly chars: number; readonly nodes: number; readonly depth: number; readonly inputs: number; readonly reads: number };
export const FORMULA_NAMES: readonly string[];
export function isInputName(name: string): boolean;

export type FormulaErrorCode = 'long' | 'complex' | 'empty' | 'char' | 'end' | 'syntax' | 'name' | 'call' | 'args' | 'delay' | 'zero';
export interface FormulaError {
  ok: false;
  code: FormulaErrorCode;
  at: number;
  token: string;
}
declare const node: unique symbol;
export interface FormulaNode {
  readonly [node]: true;
}
export function parseFormula(text: string, inputs: Iterable<string>): { ok: true; root: FormulaNode; reads: Map<string, number> } | FormulaError;
export type FormulaProblem = 'zero' | 'number';
export function evalFormula(root: FormulaNode, t: number, read: (name: string, back: number) => number, problem?: (kind: FormulaProblem) => void): number;
