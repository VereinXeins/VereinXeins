import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation, useParams } from "@tanstack/react-router";
import { useState } from "react";

import { dataWhileAllowed } from "../../api/errors";
import { openPublicSurvey, type PublicSurvey, type SurveyValue } from "../../api/gen";
import { answerPublicSurveyMutation } from "../../api/gen/@tanstack/react-query.gen";
import { BrandMark } from "../../shared/BrandMark";
import { ColorModeToggle } from "../../shared/ColorModeToggle";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDate } from "../../shared/format";
import { HeroBanner } from "../../shared/HeroBanner";
import { FormFiller } from "./FormFiller";
import { QuestionBox } from "./QuestionBox";

type Link = { tenantId: string; token: string };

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
  const [sent, setSent] = useState(false);
  const query = useQuery({
    queryKey: ["public-survey", tenantId, token],
    queryFn: async ({ signal }) => (await openPublicSurvey({ path: { tenantId }, body: { token }, signal, throwOnError: true })).data,
  });
  const survey = dataWhileAllowed(query);

  if (!survey) {
    return query.isPending ? <CircularProgress /> : <ErrorAlert error={query.error} />;
  }
  const { name, description, deadline, mandatory, anonymous, closed } = survey;
  return (
    <Stack spacing={3}>
      <HeroBanner
        overline="Umfrage"
        title={name}
        text={`Antworten bis ${formatDate(deadline)}. ${mandatory ? "Die Teilnahme ist Pflicht." : "Die Teilnahme ist freiwillig."}${anonymous ? " Die Umfrage ist anonym." : ""}`}
      />
      <Typography sx={{ whiteSpace: "pre-line" }}>{description}</Typography>
      {sent ? (
        <Alert severity="success">Danke, deine Antwort ist angekommen.</Alert>
      ) : closed ? (
        <Alert severity="info">Die Frist ist abgelaufen. Antworten ist nicht mehr möglich.</Alert>
      ) : (
        <AnswerForm survey={survey} link={link} onSent={() => setSent(true)} />
      )}
    </Stack>
  );
}

function AnswerForm({ survey, link, onSent }: { survey: PublicSurvey; link: Link; onSent: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const answer = useMutation({
    ...answerPublicSurveyMutation(),
    onSuccess: onSent,
  });

  const submit = (values: SurveyValue[]) =>
    answer.mutate({
      path: { tenantId: link.tenantId },
      body: { token: link.token, values, ...(!survey.anonymous && { name, email }) },
    });

  return (
    <FormFiller
      items={survey.items}
      submitLabel="Absenden"
      pending={answer.isPending}
      onSubmit={submit}
      intro={
        !survey.anonymous && (
          <QuestionBox>
            <Stack spacing={2.5}>
              <TextField
                label="Name des Mitglieds"
                required
                fullWidth
                value={name}
                onChange={(e) => setName(e.target.value)}
                helperText="Vor- und Nachname. Wenn du für dein Kind antwortest: der Name des Kindes."
                slotProps={{ htmlInput: { maxLength: 200 } }}
              />
              <TextField
                label="E-Mail-Adresse"
                type="email"
                required
                fullWidth
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                helperText="Die Adresse, die der Verein kennt. Bei Kindern die eines Elternteils."
                slotProps={{ htmlInput: { maxLength: 254 } }}
              />
            </Stack>
          </QuestionBox>
        )
      }
      outro={
        <>
          <Typography variant="body2" color="textSecondary">
            {survey.anonymous
              ? "Deine Antwort wird ohne Namen gespeichert. Bitte antworte nur einmal und schreib keine Namen in freie Felder."
              : "Deine Antwort sehen mit dem angegebenen Namen die verantwortliche Person und alle, denen sie Zugriff gibt. Die E-Mail-Adresse sieht nur die verantwortliche Person."}{" "}
            Nach dem Absenden lässt sich die Antwort nicht mehr ändern.
          </Typography>
          <ErrorAlert error={answer.error} />
        </>
      }
    />
  );
}
