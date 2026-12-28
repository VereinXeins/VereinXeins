import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";

import type { SurveyAnswer, SurveyRecipient } from "../../api/gen";
import type { useAnswerAssignment } from "./useAnswerAssignment";

function distinctName(person: SurveyRecipient, all: SurveyRecipient[]): string {
  const namesakes = all.filter((p) => p.name === person.name);
  if (namesakes.length === 1) {
    return person.name;
  }
  const details = [`${namesakes.indexOf(person) + 1}`, person.guardianName && `Elternteil ${person.guardianName}`, person.email, person.phone];
  return `${person.name} (${details.filter(Boolean).join(", ")})`;
}

type Props = { answer: SurveyAnswer; assignment: ReturnType<typeof useAnswerAssignment> };

export function MemberSelect({ answer, assignment: { people, pending, assign } }: Props) {
  if (!people) {
    return answer.member?.name ?? "Nicht zugeordnet";
  }
  return (
    <TextField
      select
      size="small"
      fullWidth
      sx={{ minWidth: 180 }}
      value={answer.member?.participantId ?? ""}
      disabled={pending}
      onChange={(e) => assign(answer, e.target.value || undefined)}
      slotProps={{ select: { displayEmpty: true, SelectDisplayProps: { "aria-label": `Mitglied zur Antwort von ${answer.name}` } } }}
    >
      <MenuItem value="">Nicht zugeordnet</MenuItem>
      {people.map((p) => (
        <MenuItem key={p.participantId} value={p.participantId}>
          {distinctName(p, people)}
        </MenuItem>
      ))}
    </TextField>
  );
}
