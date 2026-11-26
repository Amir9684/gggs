import {
  abs,
  add,
  complex,
  scale,
  solveLinearSystem,
  sub,
  type Complex,
} from './complex';

/** One span of a line and the footing of the tower at its far end. */
export interface DawalibiSpan {
  /** Span length (m). */
  length: number;
  /** Footing resistance of the tower at the end of this span (ohm). */
  towerFootingResistance: number;
}

/**
 * One line between the substation under study and a remote substation.
 * The remote end has an equivalent voltage source Vk behind it; the last
 * tower's footing is the remote substation's ground.
 */
export interface DawalibiLine {
  /** Equivalent source voltage at the remote end, Vk (V, complex). */
  voltageSource: Complex;
  /** Ground wire impedance, Zgw (ohm/km, complex). */
  groundWireImpedance: Complex;
  /** Mutual impedance ground wire - phase conductor, Zgm (ohm/km, complex). */
  mutualImpedance: Complex;
  /**
   * Impedance of the phase conductor per span, Za (ohm, complex). The
   * Windows program hard-codes 0.1 + j0.425 ohm for every span of every
   * line, whatever its length; that is the default here.
   */
  phaseImpedancePerSpan?: Complex;
  /** Spans from the substation under study outward; at least two. */
  spans: readonly DawalibiSpan[];
}

export interface DawalibiInput {
  /** Ground grid resistance of the substation under study, Rg (ohm). */
  gridResistance: number;
  lines: readonly DawalibiLine[];
}

export interface DawalibiResult {
  /** Percent of the arc current that flows into the grid: |I0 / sum(IF)| · 100. */
  splitFactor: number;
  /** Current into the grid of the substation, I0 (A, complex). */
  gridCurrent: Complex;
  /** Total fault (arc) current in the phase conductors, sum of IF (A, complex). */
  totalFaultCurrent: Complex;
  /** Phase conductor current of each line, IF (A). */
  lineCurrents: Complex[];
  /** Current into the remote substation of each line, Ik (A). */
  remoteCurrents: Complex[];
  /** Loop (mesh) currents of each line's ground wire ladder, one per span (A). */
  meshCurrents: Complex[][];
}

export const DEFAULT_PHASE_IMPEDANCE_PER_SPAN: Complex = { re: 0.1, im: 0.425 };

/**
 * Dawalibi ("Accurate") split factor (Windows `DawalibiProgram.bas`), for
 * a fault at the substation fed by lines with voltage sources at their
 * remote ends.
 *
 * Each line's ground wire is a ladder of meshes: mesh i is bounded by the
 * footings of towers i−1 and i and holds the ground wire span i. With
 * R0 = Rg, Zg_i = Zgw · L_i / 1000, Zm_i = Zgm · L_i / 1000,
 * S_i = Zg_i − Zm_i and T_i = R(i−1) + Zg_i + R(i), the mesh currents I_i
 * and the phase current IF of the line satisfy
 *
 *   (Zg_1 + R1) I_1 − R1 I_2 + Rg · I0     = S_1 · IF
 *   T_i I_i − R(i−1) I_(i−1) − R(i) I_(i+1) = S_i · IF      (1 < i < n)
 *   T_n I_n − R(n−1) I_(n−1)               = S_n · IF
 *   HF · IF − sum(S_i · I_i)               = Vk,   HF = sum(Za + Zg_i − 2·Zm_i)
 *
 * and the current into the grid is the sum of the first mesh currents of
 * all lines: I0 = sum over lines of I_1. The last mesh current is the
 * current Ik into the remote substation. Sf = |I0 / sum(IF)| · 100.
 *
 * The Windows program eliminates the mesh currents symbolically with a
 * chain of coefficient arrays (alfa, beta, gama, delta, epsi, teta, ...)
 * and then zeroes matrix entries below 1e-4; this solves the same
 * equations directly. The spec checks it against a line-by-line port of
 * that recursion.
 *
 * Not ported: a line with a single span (the Windows recursion gives the
 * grid resistance a different sign there and drops its effect), double
 * circuit lines, faults along a line and disjointed ground wires.
 */
export function computeDawalibiSplitFactor(
  input: DawalibiInput,
): DawalibiResult {
  const { gridResistance, lines } = input;

  if (!(gridResistance > 0)) {
    throw new Error('Grid resistance must be positive.');
  }
  if (lines.length === 0) {
    throw new Error('At least one line is required.');
  }

  // Unknown layout: for each line its n mesh currents then IF, then I0.
  const offsets: number[] = [];
  let size = 0;
  for (const line of lines) {
    if (line.spans.length < 2) {
      throw new Error('Each line needs at least two spans.');
    }
    if (!(line.groundWireImpedance.re > 0)) {
      throw new Error('Ground wire resistance must be positive.');
    }
    for (const span of line.spans) {
      if (!(span.length > 0)) throw new Error('Span length must be positive.');
      if (!(span.towerFootingResistance > 0)) {
        throw new Error('Tower footing resistance must be positive.');
      }
    }
    offsets.push(size);
    size += line.spans.length + 1;
  }
  const gridIndex = size;
  size += 1;

  const matrix: Complex[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => complex(0)),
  );
  const rhs: Complex[] = new Array<Complex>(size).fill(complex(0));
  const put = (row: number, column: number, value: Complex) => {
    matrix[row][column] = add(matrix[row][column], value);
  };

  lines.forEach((line, k) => {
    const n = line.spans.length;
    const base = offsets[k];
    const meshIndex = (i: number) => base + i - 1; // mesh i = 1..n
    const phaseIndex = base + n;

    const za = line.phaseImpedancePerSpan ?? DEFAULT_PHASE_IMPEDANCE_PER_SPAN;
    const zg = line.spans.map((span) =>
      scale(line.groundWireImpedance, span.length / 1000),
    );
    const zm = line.spans.map((span) =>
      scale(line.mutualImpedance, span.length / 1000),
    );
    const s = zg.map((value, i) => sub(value, zm[i]));
    // Tower footings R(0) = Rg, R(1..n).
    const r = [
      gridResistance,
      ...line.spans.map((span) => span.towerFootingResistance),
    ];
    const t = (i: number) => add(zg[i - 1], complex(r[i - 1] + r[i]));

    // Mesh equations.
    put(meshIndex(1), meshIndex(1), add(zg[0], complex(r[1])));
    put(meshIndex(1), meshIndex(2), complex(-r[1]));
    put(meshIndex(1), gridIndex, complex(r[0]));
    put(meshIndex(1), phaseIndex, scale(s[0], -1));

    for (let i = 2; i <= n; i += 1) {
      const row = meshIndex(i);
      put(row, row, t(i));
      put(row, meshIndex(i - 1), complex(-r[i - 1]));
      if (i < n) put(row, meshIndex(i + 1), complex(-r[i]));
      put(row, phaseIndex, scale(s[i - 1], -1));
    }

    // Phase conductor loop: HF · IF − sum(S_i · I_i) = Vk.
    let loopImpedance = complex(0);
    for (let i = 0; i < n; i += 1) {
      loopImpedance = add(loopImpedance, sub(add(za, zg[i]), scale(zm[i], 2)));
    }
    put(phaseIndex, phaseIndex, loopImpedance);
    for (let i = 1; i <= n; i += 1) {
      put(phaseIndex, meshIndex(i), scale(s[i - 1], -1));
    }
    rhs[phaseIndex] = line.voltageSource;

    // Grid current: I0 = sum of the first mesh currents.
    put(gridIndex, meshIndex(1), complex(-1));
  });
  put(gridIndex, gridIndex, complex(1));

  const x = solveLinearSystem(matrix, rhs);

  const lineCurrents = lines.map(
    (line, k) => x[offsets[k] + line.spans.length],
  );
  const totalFaultCurrent = lineCurrents.reduce(
    (sum, value) => add(sum, value),
    complex(0),
  );
  if (abs(totalFaultCurrent) === 0) {
    throw new Error('The total fault current must not be zero.');
  }

  const gridCurrent = x[gridIndex];

  return {
    splitFactor: (abs(gridCurrent) / abs(totalFaultCurrent)) * 100,
    gridCurrent,
    totalFaultCurrent,
    lineCurrents,
    remoteCurrents: lines.map(
      (line, k) => x[offsets[k] + line.spans.length - 1],
    ),
    meshCurrents: lines.map((line, k) =>
      Array.from({ length: line.spans.length }, (_, i) => x[offsets[k] + i]),
    ),
  };
}
