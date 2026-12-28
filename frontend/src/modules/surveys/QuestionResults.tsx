import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Typography from "@mui/material/Typography";

import type { SurveyCount, SurveyItem, SurveyQuestionResult } from "../../api/gen";
import { formatDate } from "../../shared/format";
import { Meter } from "../../shared/Meter";
import { PagedList } from "../../shared/PagedList";
import { PieChart, PieKey } from "../../shared/PieChart";
import { usePages } from "../../shared/usePages";
import { formatExact, formatRounded } from "./form";

export function QuestionResults({ item, number, result }: { item: SurveyItem; number: number; result: SurveyQuestionResult }) {
  const texts = usePages(result.texts, 10);
  const figures = [
    `Antworten: ${result.answered}`,
    result.average !== undefined && `Durchschnitt: ${formatRounded(result.average)}`,
    result.sum !== undefined && `Summe: ${formatRounded(result.sum)}`,
    result.score !== undefined && `Net Promoter Score: ${formatRounded(result.score)}`,
  ].filter(Boolean);

  return (
    <section>
      <Typography component="h3" sx={{ fontWeight: 600 }}>
        {number}. {item.title}
      </Typography>
      <Typography variant="body2" color="textSecondary">
        {figures.join(" · ")}
      </Typography>
      {result.counts.length > 0 && <Counts item={item} counts={result.counts} answered={result.answered} />}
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
        <PagedList label={`Texte zu ${item.title}`} pager={texts.pager} variant="embedded">
          <Box component="ul" sx={{ my: 1, pl: 2.5 }}>
            {texts.rows.map((text, i) => (
              <Typography key={i} component="li" variant="body2" sx={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>
                {text}
              </Typography>
            ))}
          </Box>
        </PagedList>
      )}
    </section>
  );
}

// More slices than colours, or shares that do not add up to a whole, are easier to read as bars.
const maxSlices = 6;
const asPie = (item: SurveyItem, counts: SurveyCount[], answered: number) => item.type === "choice" && !item.multiple && counts.length <= maxSlices && answered > 0;

function Counts({ item, counts, answered }: { item: SurveyItem; counts: SurveyCount[]; answered: number }) {
  const isRanking = item.type === "ranking";
  const label = (c: SurveyCount) => (item.type === "date" ? formatDate(c.key) : item.type === "text" ? formatExact(Number(c.key)) : c.label);
  // Dates and numbers can have any number of different answers, options cannot.
  const open = item.type === "date" || item.type === "text";
  const pages = usePages(counts);
  const pie = asPie(item, counts, answered);
  const table = (
    <Table size="small" stickyHeader={open}>
      <TableHead>
        <TableRow>
          <TableCell>Antwort</TableCell>
          <TableCell align="right">{isRanking ? "Mittlerer Platz" : "Anzahl"}</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {(open ? pages.rows : counts).map((c, i) => (
          <TableRow key={c.key}>
            <TableCell sx={{ py: 1.25 }}>
              {pie ? (
                <Stack direction="row" spacing={1.25} sx={{ alignItems: "center" }}>
                  <PieKey index={i} />
                  <span>{label(c)}</span>
                </Stack>
              ) : (
                label(c)
              )}
              {!isRanking && !pie && (
                <Box sx={{ mt: 0.75 }}>
                  <Meter value={c.count} max={answered} label={`Anteil ${label(c)}`} />
                </Box>
              )}
            </TableCell>
            <TableCell align="right" sx={{ width: 130, whiteSpace: "nowrap" }}>
              {isRanking ? (
                c.averageRank === undefined ? "–" : formatRounded(c.averageRank)
              ) : (
                <>
                  <strong>{c.count}</strong>
                  {answered > 0 && ` · ${Math.round((c.count / answered) * 100)} %`}
                </>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
  if (pie) {
    return (
      <Stack direction={{ xs: "column", sm: "row" }} spacing={3} sx={{ alignItems: "center", mt: 1.5 }}>
        <PieChart slices={counts} label={`Tortendiagramm zu ${item.title}`} />
        <TableContainer>{table}</TableContainer>
      </Stack>
    );
  }
  return open ? (
    <PagedList label={`Antworten zu ${item.title}`} pager={pages.pager} variant="embedded">
      {table}
    </PagedList>
  ) : (
    <TableContainer>{table}</TableContainer>
  );
}
