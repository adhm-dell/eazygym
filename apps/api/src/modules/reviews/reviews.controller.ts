import {
  Controller,
  Get,
  Post,
  Body,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiTags, ApiOperation, ApiBearerAuth } from "@nestjs/swagger";
import { ReviewsService } from "./reviews.service";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { GymContextGuard } from "../../common/guards/gym-context.guard";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import {
  SubmitMemberReviewsBatchSchema,
  type SubmitMemberReviewsBatchDto,
} from "@gym/contracts";

@ApiTags("Reviews")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, GymContextGuard)
@Controller("reviews")
export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Get("my/pending")
  @Roles("MEMBER")
  @ApiOperation({
    summary: "Get member's pending review prompts (>= 7 days after subscription start) and history",
  })
  async getMyPendingReviews(@Req() req: any) {
    const memberId = req.user?.id || req.user?.sub;
    return this.reviewsService.getMemberPendingReviews(req.gymId, memberId);
  }

  @Post("my")
  @Roles("MEMBER")
  @ApiOperation({
    summary: "Submit member feedback review(s) for coach and/or gym experience",
  })
  async submitMyReviews(
    @Req() req: any,
    @Body(new ZodValidationPipe(SubmitMemberReviewsBatchSchema))
    dto: SubmitMemberReviewsBatchDto
  ) {
    const memberId = req.user?.id || req.user?.sub;
    return this.reviewsService.submitMemberReviews(req.gymId, memberId, dto);
  }

  @Get("coach/my")
  @Roles("COACH")
  @ApiOperation({
    summary: "Get logged-in coach's reviews and monthly performance scorecard",
  })
  async getMyCoachReviews(
    @Req() req: any,
    @Query("month") monthParam?: string
  ) {
    const coachId = req.user?.id || req.user?.sub;
    const now = new Date();
    let year = now.getFullYear();
    let month = now.getMonth() + 1;
    if (monthParam && /^\d{4}-\d{2}$/.test(monthParam)) {
      const [y, m] = monthParam.split("-").map(Number);
      if (y && m) {
        year = y;
        month = m;
      }
    }
    return this.reviewsService.getCoachOwnReviews(req.gymId, coachId, year, month);
  }

  @Get("coach-scorecard")
  @Roles("GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({
    summary:
      "Automatic monthly coach performance ranking based on reviews, sales, and zero deductions",
  })
  async getCoachScorecard(
    @Req() req: any,
    @Query("month") monthParam?: string
  ) {
    const now = new Date();
    let year = now.getFullYear();
    let month = now.getMonth() + 1;
    if (monthParam && /^\d{4}-\d{2}$/.test(monthParam)) {
      const [y, m] = monthParam.split("-").map(Number);
      if (y && m) {
        year = y;
        month = m;
      }
    }
    return this.reviewsService.getCoachMonthlyScorecard(req.gymId, year, month);
  }

  @Get()
  @Roles("GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({
    summary: "List all member reviews for the gym with summary stats and filters",
  })
  async listAdminReviews(
    @Req() req: any,
    @Query("targetType") targetType?: string,
    @Query("coachId") coachId?: string,
    @Query("rating") rating?: string,
    @Query("maxRating") maxRating?: string,
    @Query("minRating") minRating?: string,
    @Query("month") month?: string,
    @Query("search") search?: string
  ) {
    return this.reviewsService.listAdminReviews(req.gymId, {
      targetType,
      coachId,
      rating: rating ? Number(rating) : undefined,
      maxRating: maxRating ? Number(maxRating) : undefined,
      minRating: minRating ? Number(minRating) : undefined,
      month,
      search,
    });
  }
}
