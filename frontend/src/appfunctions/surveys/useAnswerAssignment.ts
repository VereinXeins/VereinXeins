import { useMutation, useQuery } from "@tanstack/react-query";

import { dataWhileAllowed } from "../../api/errors";
import type { Survey, SurveyAnswer, SurveyResults } from "../../api/gen";
import { assignSurveyAnswerMutation, getSurveyDistributionOptions } from "../../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../../features/auth/session";
import { useReloadSurvey } from "./queries";

// Only the responsible person may assign answers, so only they get the people to choose from.
export function useAnswerAssignment(survey: Survey, results: SurveyResults, responsible: boolean) {
  const { id: tenantId } = useTenant();
  const path = { tenantId, surveyId: survey.id };
  const distribution = useQuery({ ...getSurveyDistributionOptions({ path }), enabled: responsible });
  const people = responsible ? dataWhileAllowed(distribution)?.recipients : undefined;
  const reload = useReloadSurvey(path);
  const assign = useMutation({ ...assignSurveyAnswerMutation(), onSuccess: reload, onError: reload });

  return {
    people,
    pending: assign.isPending,
    error: assign.error,
    reset: assign.reset,
    assign: (answer: SurveyAnswer, participantId: string | undefined) =>
      assign.mutate({ path: { ...path, answerId: answer.id }, body: { version: results.version, participantId } }),
  };
}
