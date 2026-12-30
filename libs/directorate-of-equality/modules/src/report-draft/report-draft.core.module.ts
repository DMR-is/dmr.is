import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { CompanyCoreModule } from '../company/company.core.module'
import { ConfigCoreModule } from '../config/config.core.module'
import { EqualityPlanUploadCoreModule } from '../equality-plan-upload/equality-plan-upload.core.module'
import { ImportUploadCoreModule } from '../import-upload/import-upload.core.module'
import { ReportModel } from '../report/models/report.model'
import { ReportContentCoreModule } from '../report-content/report-content.core.module'
import { ReportCriterionModel } from '../report-criterion/models/report-criterion.model'
import { ReportSubCriterionModel } from '../report-criterion/models/report-sub-criterion.model'
import { ReportSubCriterionStepModel } from '../report-criterion/models/report-sub-criterion-step.model'
import { ReportEmployeeModel } from '../report-employee/models/report-employee.model'
import { ReportEmployeeOutlierModel } from '../report-employee/models/report-employee-outlier.model'
import { ReportEmployeePersonalCriterionStepModel } from '../report-employee/models/report-employee-personal-criterion-step.model'
import { ReportEmployeeRoleModel } from '../report-employee/models/report-employee-role.model'
import { ReportEmployeeRoleCriterionStepModel } from '../report-employee/models/report-employee-role-criterion-step.model'
import { ReportOutlierGroupModel } from '../report-employee/models/report-outlier-group.model'
import { ReportExcelCoreModule } from '../report-excel/report-excel.core.module'
import { ReportFinalizeCoreModule } from '../report-finalize/report-finalize.core.module'
import { ReportIdentifierCoreModule } from '../report-identifier/report-identifier.core.module'
import { ReportResultCoreModule } from '../report-result/report-result.core.module'
import { ReportDraftAnalysisService } from './analysis/report-draft-analysis.service'
import { IReportDraftAnalysisService } from './analysis/report-draft-analysis.service.interface'
import { ReportDraftAssignmentService } from './assignment/report-draft-assignment.service'
import { IReportDraftAssignmentService } from './assignment/report-draft-assignment.service.interface'
import { ReportDraftCriterionService } from './criterion/report-draft-criterion.service'
import { IReportDraftCriterionService } from './criterion/report-draft-criterion.service.interface'
import { ReportDraftService } from './draft/report-draft.service'
import { IReportDraftService } from './draft/report-draft.service.interface'
import { ReportDraftEmployeeService } from './employee/report-draft-employee.service'
import { IReportDraftEmployeeService } from './employee/report-draft-employee.service.interface'
import { ReportDraftLimitsService } from './limits/report-draft-limits.service'
import { IReportDraftLimitsService } from './limits/report-draft-limits.service.interface'
import { ReportDraftOutlierGroupService } from './outlier-group/report-draft-outlier-group.service'
import { IReportDraftOutlierGroupService } from './outlier-group/report-draft-outlier-group.service.interface'
import { ReportDraftRoleService } from './role/report-draft-role.service'
import { IReportDraftRoleService } from './role/report-draft-role.service.interface'
import { ReportDraftSeedService } from './seed/report-draft-seed.service'
import { IReportDraftSeedService } from './seed/report-draft-seed.service.interface'
import { ReportDraftStepService } from './step/report-draft-step.service'
import { IReportDraftStepService } from './step/report-draft-step.service.interface'
import { ReportDraftSubCriterionService } from './sub-criterion/report-draft-sub-criterion.service'
import { IReportDraftSubCriterionService } from './sub-criterion/report-draft-sub-criterion.service.interface'
import { ReportDraftSubmitService } from './submit/report-draft-submit.service'
import { IReportDraftSubmitService } from './submit/report-draft-submit.service.interface'
import { ReportDraftSyncService } from './sync/report-draft-sync.service'
import { IReportDraftSyncService } from './sync/report-draft-sync.service.interface'

@Module({
  imports: [
    SequelizeModule.forFeature([
      ReportModel,
      ReportEmployeeModel,
      ReportEmployeeRoleModel,
      ReportCriterionModel,
      ReportSubCriterionModel,
      ReportSubCriterionStepModel,
      ReportEmployeeRoleCriterionStepModel,
      ReportEmployeePersonalCriterionStepModel,
      ReportOutlierGroupModel,
      ReportEmployeeOutlierModel,
    ]),
    ConfigCoreModule,
    CompanyCoreModule,
    EqualityPlanUploadCoreModule,
    ReportFinalizeCoreModule,
    ReportResultCoreModule,
    ReportContentCoreModule,
    ReportExcelCoreModule,
    ReportIdentifierCoreModule,
    ImportUploadCoreModule,
  ],
  providers: [
    {
      provide: IReportDraftService,
      useClass: ReportDraftService,
    },
    {
      provide: IReportDraftAnalysisService,
      useClass: ReportDraftAnalysisService,
    },
    {
      provide: IReportDraftRoleService,
      useClass: ReportDraftRoleService,
    },
    {
      provide: IReportDraftEmployeeService,
      useClass: ReportDraftEmployeeService,
    },
    {
      provide: IReportDraftCriterionService,
      useClass: ReportDraftCriterionService,
    },
    {
      provide: IReportDraftSubCriterionService,
      useClass: ReportDraftSubCriterionService,
    },
    {
      provide: IReportDraftStepService,
      useClass: ReportDraftStepService,
    },
    {
      provide: IReportDraftAssignmentService,
      useClass: ReportDraftAssignmentService,
    },
    {
      provide: IReportDraftOutlierGroupService,
      useClass: ReportDraftOutlierGroupService,
    },
    {
      provide: IReportDraftSubmitService,
      useClass: ReportDraftSubmitService,
    },
    {
      provide: IReportDraftSeedService,
      useClass: ReportDraftSeedService,
    },
    {
      provide: IReportDraftLimitsService,
      useClass: ReportDraftLimitsService,
    },
    {
      provide: IReportDraftSyncService,
      useClass: ReportDraftSyncService,
    },
  ],
  exports: [
    IReportDraftService,
    IReportDraftAnalysisService,
    IReportDraftRoleService,
    IReportDraftEmployeeService,
    IReportDraftCriterionService,
    IReportDraftSubCriterionService,
    IReportDraftStepService,
    IReportDraftAssignmentService,
    IReportDraftOutlierGroupService,
    IReportDraftSubmitService,
    IReportDraftSeedService,
    IReportDraftSyncService,
  ],
})
export class ReportDraftCoreModule {}
