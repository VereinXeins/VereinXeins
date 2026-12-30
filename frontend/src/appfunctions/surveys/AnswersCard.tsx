import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Chip from "@mui/material/Chip";
import MuiLink from "@mui/material/Link";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Typography from "@mui/material/Typography";
import { createLink } from "@tanstack/react-router";

import type { Survey, SurveyResults } from "../../api/gen";
import { useTenant } from "../../features/auth/session";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDateTime } from "../../shared/format";
import { PagedList } from "../../shared/PagedList";
import { usePages } from "../../shared/usePages";
import { UserAvatar } from "../../shared/UserAvatar";
import { MemberSelect } from "./MemberSelect";
import { useAnswerAssignment } from "./useAnswerAssignment";

const TextLink = createLink(MuiLink);
const LinkButton = createLink(Button);

export function AnswersCard({ survey, results, responsible }: { survey: Survey; results: SurveyResults; responsible: boolean }) {
  const { id: tenantId } = useTenant();
  const assignment = useAnswerAssignment(survey, results, responsible);
  const pages = usePages(results.answers);
  const answerLink = (antwort: string) =>
    ({ to: "/vereine/$tenantId/umfragen/$surveyId", params: { tenantId, surveyId: survey.id }, search: { antwort } }) as const;

  return (
    <Card>
      <Box sx={{ p: 2 }}>
        <Typography variant="h6" component="h2">
          Einzelne Antworten
        </Typography>
        <Typography variant="body2" color="textSecondary">
          Wähle eine Person, um alles zu sehen, was sie geantwortet hat.
        </Typography>
        <ErrorAlert error={assignment.error} />
      </Box>
      <PagedList label="Einzelne Antworten" pager={pages.pager} variant="embedded">
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow>
              <TableCell>Angegeben</TableCell>
              <TableCell>Mitglied</TableCell>
              <TableCell>Zeitpunkt</TableCell>
              <TableCell align="right" />
            </TableRow>
          </TableHead>
          <TableBody>
            {pages.rows.map((a) => (
              <TableRow key={a.id} hover>
                <TableCell sx={{ py: 1.25 }}>
                  <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
                    <UserAvatar name={a.name} size={36} />
                    <Box sx={{ minWidth: 0 }}>
                      <Stack direction="row" sx={{ alignItems: "center", flexWrap: "wrap", columnGap: 1 }}>
                        <TextLink {...answerLink(a.id)} color="inherit" sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>
                          {a.name}
                        </TextLink>
                        {!a.counted && <Chip size="small" variant="outlined" label="zählt nicht" />}
                      </Stack>
                      {a.email && (
                        <Typography variant="body2" color="textSecondary" sx={{ overflowWrap: "anywhere" }}>
                          {a.email}
                        </Typography>
                      )}
                    </Box>
                  </Stack>
                </TableCell>
                <TableCell>
                  <MemberSelect answer={a} assignment={assignment} />
                </TableCell>
                <TableCell sx={{ color: "text.secondary", whiteSpace: "nowrap" }}>{formatDateTime(a.receivedAt)}</TableCell>
                <TableCell align="right">
                  <LinkButton
                    {...answerLink(a.id)}
                    size="small"
                    endIcon={<ChevronRightIcon />}
                    aria-label={`Antwort von ${a.name} ansehen`}
                    sx={{ whiteSpace: "nowrap" }}
                  >
                    Ansehen
                  </LinkButton>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </PagedList>
    </Card>
  );
}
