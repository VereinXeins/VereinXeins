import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import type { ReactNode } from "react";

import { errorMessage } from "../../api/errors";
import type { TaskDetail } from "../../api/gen";
import { Overtaken } from "./changes";

type Props = {
  field: { changed: boolean; error: unknown; save: () => void; replace: () => void; discard: () => void };
  /** What is saved now, if someone else has changed the same field. */
  show: (now: TaskDetail) => ReactNode;
};

/** Says why an input is not saved and asks what to do with it. */
export function FieldProblem({ field: { changed, error, save, replace, discard }, show }: Props) {
  if (!changed || !error) {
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
        errorMessage(error)
      )}
      <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: "wrap", mt: 1 }}>
        <Button size="small" variant="outlined" onClick={() => (overtaken ? replace() : save())}>
          {overtaken ? "Meine Eingabe speichern" : "Noch einmal versuchen"}
        </Button>
        <Button size="small" color="inherit" onClick={discard}>
          {overtaken ? "Gespeichertes behalten" : "Verwerfen"}
        </Button>
      </Stack>
    </Alert>
  );
}
