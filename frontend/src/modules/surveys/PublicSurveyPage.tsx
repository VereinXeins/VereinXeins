import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import CircularProgress from "@mui/material/CircularProgress";
import FormControl from "@mui/material/FormControl";
import FormControlLabel from "@mui/material/FormControlLabel";
import FormGroup from "@mui/material/FormGroup";
import FormLabel from "@mui/material/FormLabel";
import Radio from "@mui/material/Radio";
import RadioGroup from "@mui/material/RadioGroup";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useParams } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";

import { dataWhileAllowed } from "../../api/errors";
import { openPublicSurvey, type PublicSurvey } from "../../api/gen";
import { answerPublicSurveyMutation } from "../../api/gen/@tanstack/react-query.gen";
import { BrandMark } from "../../shared/BrandMark";
import { ColorModeToggle } from "../../shared/ColorModeToggle";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDate } from "../../shared/format";

type Link = { tenantId: string; token: string };

const publicSurveyKey = ({ tenantId, token }: Link) => ["public-survey", tenantId, token];

export function PublicSurveyPage() {
  const { tenantId } = useParams({ from: "/umfrage/$tenantId" });
  const token = useLocation({ select: (l) => l.hash });

  return (
    <Box sx={{ maxWidth: 640, mx: "auto", p: { xs: 2.5, sm: 4 } }}>
      <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center", mb: 4 }}>
        <BrandMark />
        <ColorModeToggle />
      </Stack>
      <main>{token ? <Survey key={token} link={{ tenantId, token }} /> : <Alert severity="error">Dieser Link ist nicht gültig.</Alert>}</main>
    </Box>
  );
}

function Survey({ link }: { link: Link }) {
  const { tenantId, token } = link;
  const query = useQuery({
    queryKey: publicSurveyKey(link),
    queryFn: async ({ signal }) => (await openPublicSurvey({ path: { tenantId }, body: { token }, signal, throwOnError: true })).data,
  });
  const survey = dataWhileAllowed(query);

  if (!survey) {
    return query.isPending ? <CircularProgress /> : <ErrorAlert error={query.error} />;
  }
  const { name, description, deadline, mandatory, closed, ownOptionIds } = survey;
  return (
    <Stack spacing={3}>
      <div>
        <Typography variant="h4" component="h1">
          {name}
        </Typography>
        <Typography color="textSecondary" sx={{ mt: 1 }}>
          Antworten bis {formatDate(deadline)}. {mandatory ? "Die Teilnahme ist Pflicht." : "Die Teilnahme ist freiwillig."}
        </Typography>
      </div>
      <Typography sx={{ whiteSpace: "pre-line" }}>{description}</Typography>
      {ownOptionIds ? (
        <OwnAnswer survey={survey} chosen={ownOptionIds} />
      ) : closed ? (
        <Alert severity="info">Die Frist ist abgelaufen. Antworten ist nicht mehr möglich.</Alert>
      ) : (
        <AnswerForm survey={survey} link={link} />
      )}
    </Stack>
  );
}

function OwnAnswer({ survey, chosen }: { survey: PublicSurvey; chosen: string[] }) {
  return (
    <Alert severity="success">
      Danke, deine Antwort ist gespeichert:{" "}
      {survey.options
        .filter((o) => chosen.includes(o.id))
        .map((o) => o.label)
        .join(", ")}
    </Alert>
  );
}

function AnswerForm({ survey, link }: { survey: PublicSurvey; link: Link }) {
  const queryClient = useQueryClient();
  const [chosen, setChosen] = useState<string[]>([]);
  const answer = useMutation({
    ...answerPublicSurveyMutation(),
    onSuccess: (saved) => queryClient.setQueryData(publicSurveyKey(link), saved),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    answer.mutate({ path: { tenantId: link.tenantId }, body: { token: link.token, optionIds: chosen } });
  };

  return (
    <form onSubmit={submit}>
      <Stack spacing={2.5} sx={{ alignItems: "flex-start" }}>
        <FormControl component="fieldset">
          <FormLabel component="legend">{survey.multipleChoice ? "Deine Antwort (mehrere möglich)" : "Deine Antwort"}</FormLabel>
          {survey.multipleChoice ? (
            <FormGroup>
              {survey.options.map((o) => (
                <FormControlLabel
                  key={o.id}
                  label={o.label}
                  control={
                    <Checkbox
                      checked={chosen.includes(o.id)}
                      onChange={(e) => setChosen(e.target.checked ? [...chosen, o.id] : chosen.filter((id) => id !== o.id))}
                    />
                  }
                />
              ))}
            </FormGroup>
          ) : (
            <RadioGroup value={chosen[0] ?? ""} onChange={(e) => setChosen([e.target.value])}>
              {survey.options.map((o) => (
                <FormControlLabel key={o.id} value={o.id} label={o.label} control={<Radio />} />
              ))}
            </RadioGroup>
          )}
        </FormControl>
        <Typography variant="body2" color="textSecondary">
          Deine Antwort sehen mit deinem Namen die verantwortliche Person und alle, denen sie Zugriff gibt. Nach dem Absenden lässt sie sich nicht
          mehr ändern.
        </Typography>
        <ErrorAlert error={answer.error} />
        <Button type="submit" variant="contained" size="large" loading={answer.isPending} disabled={chosen.length === 0}>
          Absenden
        </Button>
      </Stack>
    </form>
  );
}
