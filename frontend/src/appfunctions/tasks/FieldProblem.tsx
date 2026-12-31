import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import type { ReactNode } from "react";

import { errorMessage } from "../../api/errors";
import type { TaskDetail } from "../../api/gen";
import { Overtaken } from "./changes";

type Props = {
  field: { changed: boolean; error: unknown; isPending: boolean; save: () => void; replace: () => void; discard: () => void };
  /** Without the right to edit the input is only kept to be read, until it is discarded. */
  canEdit: boolean;
  /** What is saved now, if someone else has changed the same field. */
  show: (now: TaskDetail) => ReactNode;
};

/** Says why an input is not saved and asks what to do with it. */
export function FieldProblem({ field: { changed, error, isPending, save, replace, discard }, canEdit, show }: Props) {
  if (!changed || isPending || (!error && canEdit)) {
    return null;
  }
  const overtaken = error instanceof Overtaken;
  return (
    <Alert severity={overtaken ? "warning" : "error"} sx={{ gridColumn: "1 / -1", "& .MuiAlert-message": { minWidth: 0 } }}>
      {overtaken ? (
        <>
          Das hat inzwischen jemand anderes geändert. Jetzt gespeichert:
          <Box sx={{ fontWeight: 600, whiteSpace: "pre-line", overflowWrap: "anywhere", maxHeight: 200, overflow: "auto" }}>{show(error.now)}</Box>
        </>
      ) : (
        (error ? errorMessage(error) : "Das ist nicht gespeichert.")
      )}
      <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: "wrap", mt: 1 }}>
        {canEdit && (
          <Button size="small" variant="outlined" onClick={() => (overtaken ? replace() : save())}>
            {overtaken ? "Meine Eingabe speichern" : "Noch einmal versuchen"}
          </Button>
        )}
        <Button size="small" color="inherit" onClick={discard}>
          {overtaken ? "Gespeichertes behalten" : "Verwerfen"}
        </Button>
      </Stack>
    </Alert>
  );
}
