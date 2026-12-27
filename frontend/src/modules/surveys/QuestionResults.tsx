import Box from "@mui/material/Box";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Typography from "@mui/material/Typography";

import type { SurveyCount, SurveyItem, SurveyQuestionResult } from "../../api/gen";
import { formatDate } from "../../shared/format";
import { formatExact, formatRounded } from "./form";

export function QuestionResults({ item, number, result }: { item: SurveyItem; number: number; result: SurveyQuestionResult }) {
  const figures = [
    `Antworten: ${result.answered}`,
    result.average !== undefined && `Durchschnitt: ${formatRounded(result.average)}`,
    result.sum !== undefined && `Summe: ${formatRounded(result.sum)}`,
    result.score !== undefined && `Net Promoter Score: ${formatRounded(result.score)}`,
  ].filter(Boolean);

  return (
    <section>
      <Typography variant="subtitle1" component="h3">
        {number}. {item.title}
      </Typography>
      <Typography variant="body2" color="textSecondary">
        {figures.join(" · ")}
      </Typography>
      {result.counts.length > 0 && <Counts item={item} counts={result.counts} />}
      {result.statements.length > 0 && (
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Aussage</TableCell>
                {item.options?.map((o) => (
                  <TableCell key={o.id} align="right">
                    {o.label}
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {result.statements.map((s) => (
                <TableRow key={s.id}>
                  <TableCell>{s.label}</TableCell>
                  {s.counts.map((c) => (
                    <TableCell key={c.key} align="right">
                      {c.count}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      {result.texts.length > 0 && (
        <Box component="ul" sx={{ my: 1, pl: 2.5 }}>
          {result.texts.map((text, i) => (
            <Typography key={i} component="li" variant="body2" sx={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>
              {text}
            </Typography>
          ))}
        </Box>
      )}
    </section>
  );
}

function Counts({ item, counts }: { item: SurveyItem; counts: SurveyCount[] }) {
  const isRanking = item.type === "ranking";
  const label = (c: SurveyCount) => (item.type === "date" ? formatDate(c.key) : item.type === "text" ? formatExact(Number(c.key)) : c.label);
  return (
    <TableContainer>
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>Antwort</TableCell>
            <TableCell align="right">{isRanking ? "Mittlerer Platz" : "Anzahl"}</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {counts.map((c) => (
            <TableRow key={c.key}>
              <TableCell>{label(c)}</TableCell>
              <TableCell align="right">{isRanking ? (c.averageRank === undefined ? "–" : formatRounded(c.averageRank)) : c.count}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
