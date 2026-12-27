import AddIcon from "@mui/icons-material/Add";
import UploadFileOutlinedIcon from "@mui/icons-material/UploadFileOutlined";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { useTenant } from "../auth/session";
import { ImportDialog } from "../members/import/ImportDialog";
import { MemberDialog } from "../members/MemberDialog";

export function MembersStep({ open }: { open: boolean }) {
  const { id: tenantId } = useTenant();
  const [dialog, setDialog] = useState<"import" | "member" | null>(null);
  const close = () => setDialog(null);

  return (
    <Stack spacing={4}>
      <Stack spacing={2} sx={{ alignItems: "flex-start" }}>
        <div>
          <Typography variant="h6" component="h3">
            Habt ihr schon eine Mitgliederliste?
          </Typography>
          <Typography color="textSecondary">
            Dann übernimm sie aus einer Excel- oder CSV-Datei. Bevor etwas gespeichert wird, siehst du genau, wer dazukommt.
          </Typography>
        </div>
        <Button variant={open ? "contained" : "outlined"} size="large" startIcon={<UploadFileOutlinedIcon />} onClick={() => setDialog("import")}>
          Liste aus Datei übernehmen
        </Button>
      </Stack>
      <Stack spacing={2} sx={{ alignItems: "flex-start" }}>
        <div>
          <Typography variant="h6" component="h3">
            Oder einzeln eintragen
          </Typography>
          <Typography color="textSecondary">Das lohnt sich, wenn es nur wenige sind.</Typography>
        </div>
        <Button variant="outlined" size="large" startIcon={<AddIcon />} onClick={() => setDialog("member")}>
          Mitglied eintragen
        </Button>
      </Stack>
      {!open && (
        <Button size="large" component={Link} to={`/vereine/${tenantId}/mitglieder`} sx={{ alignSelf: "flex-start" }}>
          Alle Mitglieder ansehen
        </Button>
      )}
      {dialog === "import" && <ImportDialog onClose={close} />}
      {dialog === "member" && <MemberDialog onClose={close} />}
    </Stack>
  );
}
