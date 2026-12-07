/**
 * Parâmetros puros (sem Phaser/DOM) dos afloramentos rochosos procedurais da pedreira.
 * Partilhados entre o renderizador de chunks e os testes unitários.
 */

/** Raio mínimo (em texels do chunk) para uma rocha ter corpo físico. */
export const PROCEDURAL_ROCK_MIN_SOLID_R = 3;

/** Fração do raio visual usada como raio do corpo Matter (deixa margem para o sprite). */
export const PROCEDURAL_ROCK_BODY_SCALE = 0.85;

export function isProceduralRockSolid(rTexels: number): boolean {
  return rTexels >= PROCEDURAL_ROCK_MIN_SOLID_R;
}

export function proceduralRockBodyRadius(rTexels: number, pxToWorld: number): number {
  return rTexels * pxToWorld * PROCEDURAL_ROCK_BODY_SCALE;
}
