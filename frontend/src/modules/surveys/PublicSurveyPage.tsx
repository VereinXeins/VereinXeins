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
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useMutation, useQuery } from "@tanstack/react-query";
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
  const [sent, setSent] = useState<string[] | null>(null);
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
      <div>
        <Typography variant="h4" component="h1">
          {name}
        </Typography>
        <Typography color="textSecondary" sx={{ mt: 1 }}>
          Antworten bis {formatDate(deadline)}. {mandatory ? "Die Teilnahme ist Pflicht." : "Die Teilnahme ist freiwillig."}
          {anonymous && " Die Umfrage ist anonym."}
        </Typography>
      </div>
      <Typography sx={{ whiteSpace: "pre-line" }}>{description}</Typography>
      {sent ? (
        <SentAnswer survey={survey} chosen={sent} />
      ) : closed ? (
        <Alert severity="info">Die Frist ist abgelaufen. Antworten ist nicht mehr möglich.</Alert>
      ) : (
        <AnswerForm survey={survey} link={link} onSent={setSent} />
      )}
    </Stack>
  );
}

function SentAnswer({ survey, chosen }: { survey: PublicSurvey; chosen: string[] }) {
  return (
    <Alert severity="success">
      Danke, deine Antwort ist angekommen:{" "}
      {survey.options
        .filter((o) => chosen.includes(o.id))
        .map((o) => o.label)
        .join(", ")}
    </Alert>
  );
}

function AnswerForm({ survey, link, onSent }: { survey: PublicSurvey; link: Link; onSent: (chosen: string[]) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const answer = useMutation({
    ...answerPublicSurveyMutation(),
    onSuccess: () => onSent(chosen),
  });

  const identified = survey.anonymous || (name.trim() !== "" && email.trim() !== "");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    answer.mutate({
      path: { tenantId: link.tenantId },
      body: { token: link.token, optionIds: chosen, ...(!survey.anonymous && { name, email }) },
    });
  };

  return (
    <form onSubmit={submit}>
      <Stack spacing={2.5} sx={{ alignItems: "flex-start" }}>
        {!survey.anonymous && (
          <>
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
          </>
        )}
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
          {survey.anonymous
            ? "Deine Antwort wird ohne Namen gespeichert. Bitte antworte nur einmal."
            : "Deine Antwort sehen mit dem angegebenen Namen die verantwortliche Person und alle, denen sie Zugriff gibt. Die E-Mail-Adresse sieht nur die verantwortliche Person."}{" "}
          Nach dem Absenden lässt sich die Antwort nicht mehr ändern.
        </Typography>
        <ErrorAlert error={answer.error} />
        <Button type="submit" variant="contained" size="large" loading={answer.isPending} disabled={chosen.length === 0 || !identified}>
          Absenden
        </Button>
      </Stack>
    </form>
  );
}
