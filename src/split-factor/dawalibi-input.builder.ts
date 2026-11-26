import type { DawalibiCalculateInput } from './dto/dawalibi-calculate.dto';
import { Complex } from './engine/complex';
import type { DawalibiInput } from './engine/dawalibi.engine';
import { computeGroundWireImpedance } from './engine/ground-wire-impedance.engine';
import type { CatalogWire } from './soni-input.builder';

/**
 * Turns the API request into the engine input. Catalog lines get their
 * ground wire impedance computed from the stored wire and the earth
 * resistivity, like the Soni and Ramezani builders do.
 */
export function buildDawalibiInput(
  request: DawalibiCalculateInput,
  wires: ReadonlyMap<string, CatalogWire>,
): DawalibiInput {
  return {
    gridResistance: request.gridResistance,
    lines: request.lines.map((line) => {
      const source = line.groundWire;
      let groundWireImpedance: Complex;

      if (source.source === 'DIRECT') {
        groundWireImpedance = source.impedance;
      } else {
        const wire = wires.get(source.groundWireId);
        if (!wire) {
          throw new Error(`Ground wire ${source.groundWireId} was not found.`);
        }
        groundWireImpedance = computeGroundWireImpedance(
          {
            acResistance: wire.acResistance,
            dcResistance: wire.dcResistance,
            gmr: wire.gmr,
            reactance: wire.reactance,
            resistanceSource: source.resistanceSource,
            reactanceSource: source.reactanceSource,
          },
          source.earthResistivity,
          request.frequency,
        );
      }

      return {
        voltageSource: line.voltageSource,
        groundWireImpedance,
        mutualImpedance: line.mutualImpedance,
        phaseImpedancePerSpan: line.phaseImpedancePerSpan,
        spans: line.spans,
      };
    }),
  };
}

/** Catalog wire ids a request refers to, without duplicates. */
export function dawalibiWireIds(request: DawalibiCalculateInput): string[] {
  const ids = new Set<string>();
  for (const line of request.lines) {
    if (line.groundWire.source === 'CATALOG') {
      ids.add(line.groundWire.groundWireId);
    }
  }
  return [...ids];
}
