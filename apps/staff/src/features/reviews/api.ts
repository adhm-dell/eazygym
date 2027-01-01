import { http } from "../../lib/api";
import type {
  AdminReviewsListResponse,
  CoachMonthlyScorecardResponse,
} from "@gym/contracts";

export interface AdminReviewsFilters {
  targetType?: "ALL" | "GYM" | "COACH";
  coachId?: string;
  rating?: number;
  maxRating?: number;
  month?: string; // YYYY-MM
  search?: string;
}

export const reviewsApi = {
  getCoachScorecard: async (month: string): Promise<CoachMonthlyScorecardResponse> => {
    return http.get<CoachMonthlyScorecardResponse>(
      `/reviews/coach-scorecard?month=${encodeURIComponent(month)}`
    );
  },

  listReviews: async (
    filters?: AdminReviewsFilters
  ): Promise<AdminReviewsListResponse> => {
    const q = new URLSearchParams();
    if (filters?.targetType && filters.targetType !== "ALL") {
      q.set("targetType", filters.targetType);
    }
    if (filters?.coachId && filters.coachId !== "ALL") {
      q.set("coachId", filters.coachId);
    }
    if (filters?.rating) {
      q.set("rating", String(filters.rating));
    }
    if (filters?.maxRating) {
      q.set("maxRating", String(filters.maxRating));
    }
    if (filters?.month) {
      q.set("month", filters.month);
    }
    if (filters?.search?.trim()) {
      q.set("search", filters.search.trim());
    }
    const qs = q.toString();
    return http.get<AdminReviewsListResponse>(`/reviews${qs ? `?${qs}` : ""}`);
  },
};
