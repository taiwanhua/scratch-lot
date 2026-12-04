import { Args, ID, Mutation, Query, Resolver } from "@nestjs/graphql";

import { CurrentOperator } from "../../../auth/decorators";
import type { OperatorContext } from "../../../database/operator-context";
import { RequirePermission } from "../../../permission/require-permission.decorator";
import { StorageService } from "../../../storage/storage.service";
import { RequireTenant } from "../../tenant-scope/require-tenant.decorator";
import { ScheduleAttendanceService } from "./attendance.service";
import {
  MakeupPunchEntryOptionsInput,
  ReassignSchedulePunchInput,
  ScheduleAttendanceByPersonInput,
  ScheduleAttendanceByStoreInput,
  ScheduleAttendanceExportInput,
} from "./dto/attendance.input";
import { MakeupPunchService } from "./makeup-punch.service";
import {
  ScheduleAttendanceByPersonPayload,
  ScheduleAttendanceByStorePayload,
  ScheduleAttendanceEntryOptionModel,
  ScheduleAttendanceExportPayload,
  ScheduleAttendancePunchModel,
} from "./models/attendance.model";

/**
 * 出勤紀錄(`schedule.attendance`;規格 14.7、14.8):讀要 `view`(只看自己的;`view-all` 看全部由 service 判斷)、
 * 匯出要 `export`、改對應排班要 `reassign-punches`、補打卡新增頁的下拉要 `create`。
 */
@RequireTenant()
@Resolver(() => ScheduleAttendanceByStorePayload)
export class ScheduleAttendanceResolver {
  constructor(
    private readonly service: ScheduleAttendanceService,
    private readonly makeup: MakeupPunchService,
    private readonly storage: StorageService,
  ) {}

  /**
   * 打卡照片的短效讀取網址(出勤紀錄上、下班時間旁的圖示點開):讀得到這張卡才給,範圍同出勤紀錄;
   * 補打卡的照片另要讀得到那筆申請。沒有照片 → null;找不到或讀不到 → `NOT_FOUND`。
   */
  @RequirePermission("schedule.attendance.view")
  @Query(() => String, { nullable: true })
  async scheduleAttendancePunchPhotoUrl(
    @Args("punchId", { type: () => ID }) punchId: string,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<string | null> {
    const path = await this.service.punchPhotoPathOf(
      operator,
      punchId,
      (submissionId) => this.makeup.canReadRequest(operator, submissionId),
    );
    return this.storage.readUrlOf(path);
  }

  @RequirePermission("schedule.attendance.view")
  @Query(() => ScheduleAttendanceByPersonPayload)
  scheduleAttendanceByPerson(
    @Args("input") input: ScheduleAttendanceByPersonInput,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<ScheduleAttendanceByPersonPayload> {
    return this.service.byPerson(operator, input);
  }

  @RequirePermission("schedule.attendance.view")
  @Query(() => ScheduleAttendanceByStorePayload)
  scheduleAttendanceByStore(
    @Args("input") input: ScheduleAttendanceByStoreInput,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<ScheduleAttendanceByStorePayload> {
    return this.service.byStore(operator, input);
  }

  @RequirePermission("schedule.attendance.export")
  @Query(() => ScheduleAttendanceExportPayload)
  scheduleAttendanceExport(
    @Args("input") input: ScheduleAttendanceExportInput,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<ScheduleAttendanceExportPayload> {
    return this.service.exportRows(operator, input);
  }

  @RequirePermission("schedule.attendance.reassign-punches")
  @Query(() => [ScheduleAttendanceEntryOptionModel])
  scheduleAttendancePunchEntryOptions(
    @Args("punchId", { type: () => ID }) punchId: string,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<ScheduleAttendanceEntryOptionModel[]> {
    return this.service.entryOptionsOfPunch(operator, punchId);
  }

  @RequirePermission("schedule.attendance.reassign-punches")
  @Mutation(() => ScheduleAttendancePunchModel)
  reassignSchedulePunch(
    @Args("input") input: ReassignSchedulePunchInput,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<ScheduleAttendancePunchModel> {
    return this.service.reassign(operator, input);
  }

  @RequirePermission("schedule.attendance.create")
  @Query(() => [ScheduleAttendanceEntryOptionModel])
  async makeupPunchEntryOptions(
    @Args("input") input: MakeupPunchEntryOptionsInput,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<ScheduleAttendanceEntryOptionModel[]> {
    const entries = await this.makeup.entryOptions(operator, input);
    return entries.map((entry) => ({
      id: entry.id,
      orgId: entry.orgId,
      orgName: "",
      date: entry.date,
      startAt: entry.startAt,
      endAt: entry.endAt,
      shortName: entry.shortName,
    }));
  }

  /** 補打卡新增 / 編輯頁:這家店的規則「打卡需上傳照片」開著 → 「照片」必填(送出時再擋一次)。 */
  @RequirePermission("schedule.attendance.create")
  @Query(() => Boolean)
  makeupPunchPhotoRequired(
    @Args("orgId", { type: () => ID }) orgId: string,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<boolean> {
    return this.makeup.photoRequired(operator, orgId);
  }

  /** 我送出、還在審核中的補打卡申請對應的排班(我的班表的「補卡審核中」)。 */
  @RequirePermission("schedule.my.view")
  @Query(() => [ID])
  myPendingMakeupPunchEntryIds(
    @CurrentOperator() operator: OperatorContext,
  ): Promise<string[]> {
    return this.makeup.pendingEntryIds(operator);
  }

  /**
   * 補打卡申請選的排班還在不在(審核畫面的警告)。只要登入就能呼叫,讀不讀得到由 service 依
   * 「讀得到這筆申請的人」判斷(出勤紀錄 view + 原規則、申請人、審核者、知會對象),其他人 `NOT_FOUND`。
   */
  @Query(() => Boolean)
  makeupPunchEntryExists(
    @Args("submissionId", { type: () => ID }) submissionId: string,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<boolean> {
    return this.makeup.entryExistsFor(operator, submissionId);
  }
}
