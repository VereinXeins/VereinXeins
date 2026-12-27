import { useQueryClient } from "@tanstack/react-query";

import {
  getSurveyDistributionQueryKey,
  getSurveyQueryKey,
  getSurveyResultsQueryKey,
  listSurveysQueryKey,
} from "../../api/gen/@tanstack/react-query.gen";

export function useReloadSurvey(path: { tenantId: string; surveyId: string }) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: getSurveyQueryKey({ path }) }),
      queryClient.invalidateQueries({ queryKey: getSurveyResultsQueryKey({ path }) }),
      queryClient.invalidateQueries({ queryKey: getSurveyDistributionQueryKey({ path }) }),
      queryClient.invalidateQueries({ queryKey: listSurveysQueryKey({ path: { tenantId: path.tenantId } }) }),
    ]);
}
