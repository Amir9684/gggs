import { Injectable } from '@nestjs/common';

import { TAuthenticatedUserType } from 'src/auth/types/authenticated-request.type';
import asyncFn from 'src/common/helper/async';
import { HttpStatus } from 'src/common/types';

import { DawalibiCalculateDto } from './dto/dawalibi-calculate.dto';
import { GroundWiresService } from './ground-wires.service';
import { describeSplitError } from './split-error-messages';
import {
  runSplitProject,
  wireIdsOf,
  type DawalibiRunDetails,
} from './split-project.runner';
import type { CatalogWire } from './soni-input.builder';

/** Stateless Dawalibi ("Accurate") split factor: nothing is saved. */
@Injectable()
export class DawalibiService {
  constructor(private readonly groundWiresService: GroundWiresService) {}

  calculate(dto: DawalibiCalculateDto, user: TAuthenticatedUserType) {
    return asyncFn(async () => {
      const project = { method: 'DAWALIBI' as const, input: dto };

      const wires = new Map<string, CatalogWire>();
      for (const id of wireIdsOf(project)) {
        const wire = await this.groundWiresService.findOwnedOrAdmin(id, user);
        if (!wire) {
          return {
            statusCode: HttpStatus.NOT_FOUND,
            data: null,
            messages: `سیم گارد با آیدی: ${id} یافت نشد.`,
          };
        }
        wires.set(id, wire);
      }

      try {
        const outcome = runSplitProject(project, wires);
        const details = outcome.details as DawalibiRunDetails;

        return {
          statusCode: HttpStatus.OK,
          messages: [],
          data: {
            splitFactor: outcome.splitFactor,
            warnings: outcome.warnings,
            gridCurrent: details.gridCurrent,
            totalFaultCurrent: details.totalFaultCurrent,
            lines: details.lines,
          },
        };
      } catch (error) {
        return {
          statusCode: HttpStatus.BAD_REQUEST,
          data: null,
          messages: `محاسبه با این داده‌ها ممکن نیست: ${describeSplitError(error)}`,
        };
      }
    });
  }
}
