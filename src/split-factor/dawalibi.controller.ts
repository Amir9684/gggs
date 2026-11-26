import { Body, Controller, Post } from '@nestjs/common';

import { Auth } from 'src/auth/decorators/auth.decorator';
import { CurrentUser } from 'src/auth/decorators/current-user.decorator';
import type { TAuthenticatedUserType } from 'src/auth/types/authenticated-request.type';

import { DawalibiCalculateDto } from './dto/dawalibi-calculate.dto';
import { DawalibiService } from './dawalibi.service';

@Auth()
@Controller('split-factor')
export class DawalibiController {
  constructor(private readonly dawalibiService: DawalibiService) {}

  /** Stateless: computes the Dawalibi split factor and saves nothing. */
  @Post('dawalibi/calculate')
  calculate(
    @Body() dto: DawalibiCalculateDto,
    @CurrentUser() user: TAuthenticatedUserType,
  ) {
    return this.dawalibiService.calculate(dto, user);
  }
}
