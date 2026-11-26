import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { GroundWire } from './entities/ground-wire.entity';
import { SplitProject } from './entities/split-project.entity';
import { DawalibiController } from './dawalibi.controller';
import { DawalibiService } from './dawalibi.service';
import { GroundWiresController } from './ground-wires.controller';
import { GroundWiresService } from './ground-wires.service';
import { RamezaniController } from './ramezani.controller';
import { RamezaniService } from './ramezani.service';
import { SplitFactorController } from './split-factor.controller';
import { SplitFactorService } from './split-factor.service';
import { SplitProjectsController } from './split-projects.controller';
import { SplitProjectsService } from './split-projects.service';

@Module({
  imports: [TypeOrmModule.forFeature([GroundWire, SplitProject])],
  controllers: [
    GroundWiresController,
    SplitFactorController,
    SplitProjectsController,
    RamezaniController,
    DawalibiController,
  ],
  providers: [
    GroundWiresService,
    SplitFactorService,
    SplitProjectsService,
    RamezaniService,
    DawalibiService,
  ],
  exports: [GroundWiresService],
})
export class SplitFactorModule {}
