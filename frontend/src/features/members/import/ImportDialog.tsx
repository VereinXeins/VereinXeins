import UploadFileOutlinedIcon from "@mui/icons-material/UploadFileOutlined";
import Dialog from "@mui/material/Dialog";
import DialogContent from "@mui/material/DialogContent";
import Step from "@mui/material/Step";
import StepLabel from "@mui/material/StepLabel";
import Stepper from "@mui/material/Stepper";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import type { MemberImportRow } from "../../../api/gen";
import { importMembersMutation, listMembersQueryKey } from "../../../api/gen/@tanstack/react-query.gen";
import { DialogHeader } from "../../../shared/DialogHeader";
import { useTenant } from "../../auth/session";
import { findHeadings, guessMapping, type Mapping } from "./columns";
import { ColumnsStep } from "./ColumnsStep";
import { FileStep } from "./FileStep";
import type { Table } from "./readTable";
import { ReviewStep } from "./ReviewStep";

const steps = ["Datei wählen", "Spalten zuordnen", "Prüfen", "Fertig"];

export function ImportDialog({ onClose }: { onClose: () => void }) {
  const { id: tenantId } = useTenant();
  const queryClient = useQueryClient();
  const [openStep, setStep] = useState(0);
  const [table, setTable] = useState<Table>({ rows: [] });
  const [headingRow, setHeadingRow] = useState<number>();
  const [mapping, setMapping] = useState<Mapping>({});
  const [rows, setRows] = useState<MemberImportRow[]>([]);

  const check = useMutation({ ...importMembersMutation(), onSuccess: () => setStep(2) });
  const save = useMutation({
    ...importMembersMutation(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: listMembersQueryKey({ path: { tenantId } }) }),
  });
  const step = save.isSuccess ? 3 : openStep;

  const preview = check.data ?? [];
  // Rows shown as skipped are not sent again: they must stay skipped even if the members have changed since.
  const confirmed = rows.filter((_, i) => preview[i]?.status === "new");
  const outcome = new Map(save.data?.map((r) => [r.line, r]));

  const openTable = (next: Table) => {
    const headings = findHeadings(next.rows);
    setTable(next);
    setHeadingRow(headings);
    setMapping(headings === undefined ? {} : guessMapping(next.rows[headings]?.cells ?? []));
    check.reset();
    setStep(1);
  };

  const closeUnlessSaving = () => {
    if (!save.isPending) {
      onClose();
    }
  };

  return (
    <Dialog
      open
      fullWidth
      maxWidth="md"
      onClose={(_, reason) => {
        // A click beside the dialog must not throw away the work done so far.
        if (reason !== "backdropClick") {
          closeUnlessSaving();
        }
      }}
    >
      <DialogHeader icon={<UploadFileOutlinedIcon />} title="Mitglieder importieren" subtitle="Aus einer Excel- oder CSV-Datei" />
      <DialogContent sx={{ flexGrow: 0, flexShrink: 0, pb: 0 }}>
        <Stepper activeStep={step === 3 ? steps.length : step} alternativeLabel sx={{ pt: 1 }}>
          {steps.map((label) => (
            <Step key={label}>
              <StepLabel>{label}</StepLabel>
            </Step>
          ))}
        </Stepper>
      </DialogContent>
      {step === 0 && <FileStep onTable={openTable} onCancel={onClose} />}
      {step === 1 && (
        <ColumnsStep
          table={table}
          headingRow={headingRow}
          onHeadingRow={setHeadingRow}
          mapping={mapping}
          onMapping={setMapping}
          error={check.error}
          pending={check.isPending}
          onBack={() => setStep(0)}
          onNext={(next) => {
            setRows(next);
            save.reset();
            check.mutate({ path: { tenantId }, body: { dryRun: true, rows: next } });
          }}
        />
      )}
      {step >= 2 && (
        <ReviewStep
          rows={rows}
          results={preview.map((r) => outcome.get(r.line) ?? r)}
          done={step === 3}
          error={save.error}
          pending={save.isPending}
          onBack={() => setStep(1)}
          onImport={() => save.mutate({ path: { tenantId }, body: { dryRun: false, rows: confirmed } })}
          onClose={onClose}
        />
      )}
    </Dialog>
  );
}
