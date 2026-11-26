import { abs, add, complex, type Complex } from '../complex';
import {
  computeDawalibiSplitFactor,
  type DawalibiInput,
  type DawalibiLine,
  type DawalibiSpan,
} from '../dawalibi.engine';
import { dawalibiByRecursion } from './dawalibi.reference';

const spans = (count: number, length = 300, footing = 10): DawalibiSpan[] =>
  Array.from({ length: count }, () => ({
    length,
    towerFootingResistance: footing,
  }));

function line(overrides: Partial<DawalibiLine> = {}): DawalibiLine {
  return {
    voltageSource: complex(20000, 0),
    groundWireImpedance: complex(0.55, 0.9),
    mutualImpedance: complex(0.05, 0.38),
    spans: spans(10),
    ...overrides,
  };
}

const input = (lines: DawalibiLine[], rg = 0.5): DawalibiInput => ({
  gridResistance: rg,
  lines,
});

const near = (a: Complex, b: Complex, relative = 1e-8) =>
  abs({ re: a.re - b.re, im: a.im - b.im }) <=
  relative * Math.max(abs(a), abs(b), 1e-12);

describe('mesh-current engine against the line-by-line Windows recursion', () => {
  const cases: Array<[string, DawalibiInput]> = [
    ['one line, 2 spans', input([line({ spans: spans(2) })])],
    ['one line, 3 spans', input([line({ spans: spans(3, 250, 7) })])],
    ['one line, 5 spans', input([line({ spans: spans(5, 400, 20) })])],
    ['one line, 12 spans', input([line({ spans: spans(12) })])],
    [
      'unequal spans and footings',
      input([
        line({
          spans: [
            { length: 220, towerFootingResistance: 8 },
            { length: 480, towerFootingResistance: 15 },
            { length: 310, towerFootingResistance: 5 },
            { length: 380, towerFootingResistance: 22 },
            { length: 150, towerFootingResistance: 12 },
          ],
        }),
      ]),
    ],
    [
      'two lines of different length and source',
      input([
        line({ spans: spans(3) }),
        line({ spans: spans(7, 350, 12), voltageSource: complex(18000, 3000) }),
      ]),
    ],
    [
      'three lines with different wires and mutual coupling',
      input(
        [
          line({
            spans: spans(4, 280, 9),
            mutualImpedance: complex(0.04, 0.3),
          }),
          line({
            spans: spans(9, 330, 14),
            groundWireImpedance: complex(0.8, 1.1),
            voltageSource: complex(19000, -2000),
            phaseImpedancePerSpan: complex(0.2, 0.5),
          }),
          line({ spans: spans(2, 500, 6), mutualImpedance: complex(0, 0) }),
        ],
        0.25,
      ),
    ],
  ];

  it.each(cases)(
    'agrees on Sf, I0 and every line current: %s',
    (_label, data) => {
      const engine = computeDawalibiSplitFactor(data);
      const reference = dawalibiByRecursion(data);

      expect(
        Math.abs(engine.splitFactor - reference.splitFactor) /
          reference.splitFactor,
      ).toBeLessThan(1e-8);
      expect(near(engine.gridCurrent, reference.gridCurrent)).toBe(true);
      engine.lineCurrents.forEach((current, i) => {
        expect(near(current, reference.lineCurrents[i])).toBe(true);
      });
    },
  );
});

describe('computeDawalibiSplitFactor', () => {
  it('sends the first mesh currents of all lines into the grid', () => {
    const result = computeDawalibiSplitFactor(
      input([line({ spans: spans(3) }), line({ spans: spans(8) })]),
    );
    const firstMeshes = result.meshCurrents.reduce(
      (sum, mesh) => add(sum, mesh[0]),
      complex(0),
    );

    expect(near(firstMeshes, result.gridCurrent, 1e-10)).toBe(true);
    expect(result.remoteCurrents).toHaveLength(2);
    expect(
      near(result.remoteCurrents[0], result.meshCurrents[0][2], 1e-12),
    ).toBe(true);
  });

  it('scales every current with the sources and leaves Sf unchanged', () => {
    const base = computeDawalibiSplitFactor(input([line()]));
    const doubled = computeDawalibiSplitFactor(
      input([line({ voltageSource: complex(40000, 0) })]),
    );
    const rotated = computeDawalibiSplitFactor(
      input([line({ voltageSource: complex(0, 20000) })]),
    );

    expect(doubled.splitFactor).toBeCloseTo(base.splitFactor, 8);
    expect(rotated.splitFactor).toBeCloseTo(base.splitFactor, 8);
    expect(abs(doubled.gridCurrent) / abs(base.gridCurrent)).toBeCloseTo(2, 8);
    expect(
      abs(doubled.totalFaultCurrent) / abs(base.totalFaultCurrent),
    ).toBeCloseTo(2, 8);
  });

  it('sends more of the arc current into a lower-resistance grid', () => {
    const low = computeDawalibiSplitFactor(input([line()], 0.1)).splitFactor;
    const high = computeDawalibiSplitFactor(input([line()], 2)).splitFactor;

    expect(low).toBeGreaterThan(high);
  });

  it('treats two identical lines symmetrically', () => {
    const result = computeDawalibiSplitFactor(input([line(), line()]));

    expect(near(result.lineCurrents[0], result.lineCurrents[1], 1e-10)).toBe(
      true,
    );
    expect(
      near(result.meshCurrents[0][0], result.meshCurrents[1][0], 1e-10),
    ).toBe(true);
  });

  it('lets mutual coupling change the result', () => {
    const coupled = computeDawalibiSplitFactor(input([line()])).splitFactor;
    const uncoupled = computeDawalibiSplitFactor(
      input([line({ mutualImpedance: complex(0, 0) })]),
    ).splitFactor;

    expect(Math.abs(coupled - uncoupled)).toBeGreaterThan(0.5);
  });

  it('uses the Windows phase conductor impedance per span unless given', () => {
    // With one line every current scales with IF, so Za and Vk drop out of Sf...
    const single = (za?: Complex) =>
      computeDawalibiSplitFactor(input([line({ phaseImpedancePerSpan: za })]))
        .splitFactor;
    expect(single(complex(1, 2))).toBeCloseTo(single(undefined), 8);

    // ...but they decide how the arc current divides between several lines.
    const twin = (za?: Complex) =>
      computeDawalibiSplitFactor(
        input([
          line({ spans: spans(4) }),
          line({ spans: spans(9), phaseImpedancePerSpan: za }),
        ]),
      ).splitFactor;
    expect(twin(complex(0.1, 0.425))).toBeCloseTo(twin(undefined), 12);
    expect(Math.abs(twin(complex(2, 3)) - twin(undefined))).toBeGreaterThan(
      0.01,
    );
  });

  it('rejects bad input', () => {
    expect(() => computeDawalibiSplitFactor(input([line()], 0))).toThrow();
    expect(() => computeDawalibiSplitFactor(input([]))).toThrow();
    expect(() =>
      computeDawalibiSplitFactor(input([line({ spans: spans(1) })])),
    ).toThrow();
    expect(() =>
      computeDawalibiSplitFactor(input([line({ spans: [] })])),
    ).toThrow();
    expect(() =>
      computeDawalibiSplitFactor(
        input([line({ groundWireImpedance: complex(0, 1) })]),
      ),
    ).toThrow();
    expect(() =>
      computeDawalibiSplitFactor(
        input([
          line({
            spans: [{ length: 0, towerFootingResistance: 10 }, ...spans(2)],
          }),
        ]),
      ),
    ).toThrow();
    expect(() =>
      computeDawalibiSplitFactor(
        input([
          line({
            spans: [{ length: 300, towerFootingResistance: 0 }, ...spans(2)],
          }),
        ]),
      ),
    ).toThrow();
    expect(() =>
      computeDawalibiSplitFactor(
        input([line({ voltageSource: complex(0, 0) })]),
      ),
    ).toThrow();
  });
});
