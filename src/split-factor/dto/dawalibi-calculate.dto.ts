import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import {
  catalogWireSchema,
  complexSchema,
  directWireSchema,
} from './soni-calculate.dto';

const dawalibiSpanSchema = z.object({
  length: z
    .number('طول span الزامیست')
    .positive('طول span باید بزرگ‌تر از صفر باشد'),
  towerFootingResistance: z
    .number('مقاومت پایه دکل الزامیست')
    .positive('مقاومت پایه دکل باید بزرگ‌تر از صفر باشد'),
});

const dawalibiLineSchema = z.object({
  name: z.string().trim().optional(),
  /** Equivalent source voltage behind the remote end of the line (V). */
  voltageSource: complexSchema,
  groundWire: z.discriminatedUnion('source', [
    directWireSchema,
    catalogWireSchema,
  ]),
  /** Mutual impedance ground wire - phase conductor, same unit as Zgw (ohm/km). */
  mutualImpedance: complexSchema.default({ re: 0, im: 0 }),
  /** Phase conductor impedance per span (ohm); the Windows program uses 0.1 + j0.425. */
  phaseImpedancePerSpan: complexSchema.default({ re: 0.1, im: 0.425 }),
  spans: z
    .array(dawalibiSpanSchema)
    .min(2, 'هر خط حداقل دو span لازم دارد')
    .max(200, 'حداکثر ۲۰۰ span برای هر خط مجاز است'),
});

const dawalibiCalculateSchema = z.object({
  gridResistance: z
    .number('مقاومت شبکه زمین الزامیست')
    .positive('مقاومت شبکه زمین باید بزرگ‌تر از صفر باشد'),
  frequency: z.number().positive().default(50),
  lines: z
    .array(dawalibiLineSchema)
    .min(1, 'حداقل یک خط لازم است')
    .max(20, 'حداکثر ۲۰ خط مجاز است'),
});

class DawalibiCalculateDto extends createZodDto(dawalibiCalculateSchema) {}

export { dawalibiCalculateSchema, DawalibiCalculateDto };
export type DawalibiCalculateInput = z.infer<typeof dawalibiCalculateSchema>;
