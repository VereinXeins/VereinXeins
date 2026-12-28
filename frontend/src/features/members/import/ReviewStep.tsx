import CheckCircleOutlinedIcon from "@mui/icons-material/CheckCircleOutlined";
import ErrorOutlinedIcon from "@mui/icons-material/ErrorOutlined";
import PersonAddAltOutlinedIcon from "@mui/icons-material/PersonAddAltOutlined";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Typography from "@mui/material/Typography";
import type { ReactNode } from "react";

import type { MemberImportResult, MemberImportRow, TargetGroup } from "../../../api/gen";
import { ErrorAlert } from "../../../shared/ErrorAlert";
import { targetGroupLabel } from "../../../shared/format";
import { IconBadge } from "../../../shared/IconBadge";
import { PagedList } from "../../../shared/PagedList";
import { usePages } from "../../../shared/usePages";
import { lacksLeadingZero } from "./columns";

type Checked = MemberImportRow & Pick<MemberImportResult, "status" | "reason">;

type Props = {
  rows: MemberImportRow[];
  // In the order of the rows.
  results: MemberImportResult[];
  done: boolean;
  error: unknown;
  pending: boolean;
  onBack: () => void;
  onImport: () => void;
  onClose: () => void;
};

const members = (n: number) => (n === 1 ? "1 Mitglied" : `${n.toLocaleString("de-DE")} Mitglieder`);

export function ReviewStep({ rows, results, done, error, pending, onBack, onImport, onClose }: Props) {
  const checked = rows.flatMap((row, i): Checked[] => {
    const result = results[i];
    return result ? [{ ...row, status: result.status, reason: result.reason }] : [];
  });
  const added = checked.filter((r) => r.status === "new");
  const existing = checked.filter((r) => r.status === "existing");
  const invalid = checked.filter((r) => r.status === "invalid");
  const oddPhones = added.filter((r) => lacksLeadingZero(r.phone)).length;

  return (
    <>
      <DialogContent>
        <Stack spacing={3}>
          {done ? (
            <Alert severity="success">
              {added.length === 0 ? "Es wurde niemand angelegt." : added.length === 1 ? "1 Mitglied wurde angelegt." : `${members(added.length)} wurden angelegt.`}
            </Alert>
          ) : (
            <Typography>Noch ist nichts gespeichert. Das passiert mit den Zeilen aus deiner Datei:</Typography>
          )}
          <Box sx={{ display: "grid", gridTemplateColumns: { sm: "repeat(3, 1fr)" }, gap: 2 }}>
            <Count icon={<PersonAddAltOutlinedIcon />} n={added.length} label={done ? "angelegt" : "werden angelegt"} />
            <Count icon={<CheckCircleOutlinedIcon />} n={existing.length} label={done ? "gab es schon" : "gibt es schon"} />
            <Count icon={<ErrorOutlinedIcon />} n={invalid.length} label="mit Fehler" />
          </Box>
          {!done && added.length === 0 && <Alert severity="info">In dieser Datei ist niemand, der neu angelegt werden kann.</Alert>}
          {!done && oddPhones > 0 && (
            <Alert severity="warning">
              {oddPhones === 1 ? "1 Telefonnummer beginnt" : `${oddPhones} Telefonnummern beginnen`} nicht mit 0 oder +. Excel lässt die erste Null oft weg. Bitte prüfe die Nummern in deiner Datei.
            </Alert>
          )}
          <Rows
            title="Mit Fehler"
            text={
              done
                ? "Diese Zeilen wurden ausgelassen. Verbessere sie in deiner Datei und importiere die Datei noch einmal: Wer schon angelegt ist, wird übersprungen."
                : "Diese Zeilen werden ausgelassen. Du kannst sie in deiner Datei verbessern und die Datei neu auswählen, jetzt oder später."
            }
            rows={invalid}
          />
          <Rows title="Gibt es schon" text="Diese Zeilen werden übersprungen. An den vorhandenen Mitgliedern ändert sich nichts." rows={existing} />
          {!done && <Rows title="Werden angelegt" rows={added} />}
          <ErrorAlert error={error} />
        </Stack>
      </DialogContent>
      <DialogActions>
        {done ? (
          <Button variant="contained" onClick={onClose}>
            Fertig
          </Button>
        ) : (
          <>
            <Button onClick={onClose} disabled={pending}>
              Abbrechen
            </Button>
            <Button onClick={onBack} disabled={pending}>
              Zurück
            </Button>
            <Button variant="contained" loading={pending} disabled={added.length === 0} onClick={onImport}>
              {added.length === 0 ? "Importieren" : `${members(added.length)} importieren`}
            </Button>
          </>
        )}
      </DialogActions>
    </>
  );
}

function Count({ icon, n, label }: { icon: ReactNode; n: number; label: string }) {
  return (
    <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", p: 1.5, border: 1, borderColor: "divider", borderRadius: 1 }}>
      <IconBadge>{icon}</IconBadge>
      <Typography>
        <Box component="span" sx={{ fontWeight: 700, fontSize: "1.5rem", mr: 0.75 }}>
          {n.toLocaleString("de-DE")}
        </Box>
        {label}
      </Typography>
    </Stack>
  );
}

function Rows({ title, text, rows }: { title: string; text?: string; rows: Checked[] }) {
  const pages = usePages(rows, 10);
  if (rows.length === 0) {
    return null;
  }
  return (
    <section aria-label={title}>
      <Typography variant="h6" component="h3">
        {title}
      </Typography>
      {text && <Typography color="textSecondary">{text}</Typography>}
      <Box sx={{ mt: 1.5 }}>
        <PagedList label={`Zeilen: ${title}`} pager={pages.pager} variant="embedded">
          <Table size="small" stickyHeader>
            <TableHead>
              <TableRow>
                <TableCell>Zeile</TableCell>
                <TableCell>Name</TableCell>
                <TableCell>{rows[0]?.status === "new" ? "Zielgruppen und Kontakt" : "Grund"}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {pages.rows.map((r) => (
                <TableRow key={r.line}>
                  <TableCell>{r.line}</TableCell>
                  <TableCell sx={{ fontWeight: 600 }}>{`${r.firstName} ${r.lastName}`.trim() || "–"}</TableCell>
                  <TableCell>{r.reason ?? details(r)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </PagedList>
      </Box>
    </section>
  );
}

function details(r: Checked): string {
  const groups = r.targetGroups.map((g) => targetGroupLabel[g as TargetGroup]).join(", ");
  return [groups, r.guardianName && `Elternteil: ${r.guardianName}`, r.email, r.phone].filter(Boolean).join(" · ") || "–";
}
