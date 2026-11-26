import {
  abs,
  add,
  complex,
  div,
  mul,
  scale,
  solveLinearSystem,
  sub,
  type Complex,
} from '../complex';
import {
  DEFAULT_PHASE_IMPEDANCE_PER_SPAN,
  type DawalibiInput,
} from '../dawalibi.engine';

/**
 * A line-by-line transcription of `DawalibiProgram.bas` (single circuit,
 * at least two spans), kept only to check the mesh-current engine
 * against: the same coefficient arrays (A, B, C, delta, gama, alfa, epsi,
 * teta, etta, U, V, W, u2, v2, w2), the same (2P + 1) matrix, no
 * thresholding of small entries. Arrays are 1-based like the VB code.
 */
export function dawalibiByRecursion(input: DawalibiInput): {
  splitFactor: number;
  gridCurrent: Complex;
  lineCurrents: Complex[];
} {
  const P = input.lines.length;
  const N = 2 * P + 1;
  const matrix: Complex[][] = Array.from({ length: N }, () =>
    Array.from({ length: N }, () => complex(0)),
  );
  const rhs: Complex[] = Array.from({ length: N }, () => complex(0));

  const ONE = complex(1);
  const ZERO = complex(0);
  const oneMinus = (z: Complex) => sub(ONE, z);
  const createComplexArray = (length: number): Complex[] =>
    Array.from({ length }, () => complex(0));

  input.lines.forEach((line, kIndex) => {
    const n = line.spans.length;
    const za = line.phaseImpedancePerSpan ?? DEFAULT_PHASE_IMPEDANCE_PER_SPAN;

    const R: number[] = [input.gridResistance];
    const Zg: Complex[] = [ZERO];
    const Zm: Complex[] = [ZERO];

    for (const span of line.spans) {
      R.push(span.towerFootingResistance);
      Zg.push(scale(line.groundWireImpedance, span.length / 1000));
      Zm.push(scale(line.mutualImpedance, span.length / 1000));
    }

    // compose HF, S, T
    let HF = ZERO;
    const S: Complex[] = [ZERO];
    const T: Complex[] = [ZERO];

    for (let i = 1; i <= n; i += 1) {
      HF = add(HF, sub(add(za, Zg[i]), scale(Zm[i], 2)));
      S.push(sub(Zg[i], Zm[i]));
      T.push(add(Zg[i], complex(R[i - 1] + R[i])));
    }

    const T1mR0 = sub(T[1], complex(R[0]));
    const TnmRn = sub(T[n], complex(R[n]));

    // compose A, B, C
    const A = createComplexArray(n + 2);
    const B = createComplexArray(n + 2);
    const C = createComplexArray(n + 2);

    A[1] = div(complex(-R[0]), T1mR0);
    A[n] = div(complex(R[n - 1]), TnmRn);
    B[1] = div(complex(R[1]), T1mR0);
    B[n] = div(complex(-R[n]), TnmRn);
    C[1] = div(S[1], T1mR0);
    C[n] = div(S[n], TnmRn);

    for (let i = 2; i <= n - 1; i += 1) {
      A[i] = div(complex(R[i - 1]), T[i]);
      B[i] = div(complex(R[i]), T[i]);
      C[i] = div(S[i], T[i]);
    }

    // delta, gama, alfa (downwards)
    const delta = createComplexArray(n + 2);
    const gama = createComplexArray(n + 2);
    const alfa = createComplexArray(n + 2);

    delta[n + 1] = ZERO;
    delta[n] = A[n];
    gama[n + 1] = ONE;
    gama[n] = B[n];
    alfa[n + 1] = ZERO;
    alfa[n] = C[n];

    for (let i = n - 1; i >= 2; i -= 1) {
      delta[i] = div(A[i], oneMinus(mul(B[i], delta[i + 1])));
      gama[i] = mul(delta[i], scale(gama[i + 1], R[i] / R[i - 1]));
      alfa[i] = mul(
        delta[i],
        add(scale(S[i], 1 / R[i - 1]), scale(alfa[i + 1], R[i] / R[i - 1])),
      );
    }

    // epsi, teta, etta (upwards); entries from n on stay 0 like the VB arrays
    const epsi = createComplexArray(n + 2);
    const teta = createComplexArray(n + 2);
    const etta = createComplexArray(n + 2);

    epsi[0] = ZERO;
    teta[0] = ONE;
    etta[0] = ZERO;
    epsi[1] = B[1];
    teta[1] = A[1];
    etta[1] = C[1];

    for (let i = 2; i <= n - 1; i += 1) {
      epsi[i] = div(B[i], oneMinus(mul(A[i], epsi[i - 1])));
      teta[i] = mul(epsi[i], scale(teta[i - 1], R[i - 1] / R[i]));
      etta[i] = mul(
        epsi[i],
        add(scale(S[i], 1 / R[i]), scale(etta[i - 1], R[i - 1] / R[i])),
      );
    }

    // U, V, W for i = 2..n
    const U = createComplexArray(n + 2);
    const V = createComplexArray(n + 2);
    const W = createComplexArray(n + 2);

    for (let i = 2; i <= n; i += 1) {
      const den = oneMinus(mul(delta[i], epsi[i - 1]));
      U[i] = div(add(alfa[i], mul(delta[i], etta[i - 1])), den);
      V[i] = div(gama[i], den);
      W[i] = div(mul(delta[i], teta[i - 1]), den);
    }

    // u2, v2, w2 for i = 1..n
    const u2 = createComplexArray(n + 2);
    const v2 = createComplexArray(n + 2);
    const w2 = createComplexArray(n + 2);

    for (let i = 1; i <= n; i += 1) {
      const den = oneMinus(mul(epsi[i], delta[i + 1]));
      u2[i] = div(add(etta[i], mul(epsi[i], alfa[i + 1])), den);
      v2[i] = div(mul(epsi[i], gama[i + 1]), den);
      w2[i] = div(teta[i], den);
    }

    // coefficients of IF, Ik and I0
    let SU = mul(S[1], u2[1]);
    let ikSum = mul(S[1], v2[1]);
    let ioSum = mul(S[1], w2[1]);

    for (let i = 2; i <= n; i += 1) {
      SU = add(SU, mul(S[i], U[i]));
      ikSum = add(ikSum, mul(S[i], V[i]));
      ioSum = add(ioSum, mul(S[i], W[i]));
    }

    const IFCo = sub(HF, SU);
    const IkCo1 = scale(ikSum, -1);
    const IkCo2 = sub(V[n], ONE);
    const IoCo1 = scale(ioSum, -1);
    const IoCo2 = W[n];

    const k = kIndex; // 0-based line index

    matrix[k][k] = IFCo;
    matrix[k][P + k] = IkCo1;
    matrix[k][N - 1] = IoCo1;

    matrix[P + k][k] = U[n];
    matrix[P + k][P + k] = IkCo2;
    matrix[P + k][N - 1] = IoCo2;

    matrix[N - 1][k] = u2[1];
    matrix[N - 1][P + k] = v2[1];
    matrix[N - 1][N - 1] = add(matrix[N - 1][N - 1], w2[1]);

    rhs[k] = line.voltageSource;
  });

  matrix[N - 1][N - 1] = sub(matrix[N - 1][N - 1], ONE);

  const x = solveLinearSystem(matrix, rhs);
  const lineCurrents = x.slice(0, P);
  const total = lineCurrents.reduce((sum, value) => add(sum, value), ZERO);

  return {
    splitFactor: (abs(x[N - 1]) / abs(total)) * 100,
    gridCurrent: x[N - 1],
    lineCurrents,
  };
}
