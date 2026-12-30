import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useState } from "react";

import { parseTaskFilters } from "./filters";
import { TaskSpaceProvider, usePrivateSpace } from "./space";
import { TaskPage } from "./TaskPage";
import { TasksView } from "./TasksPage";

export function PrivatePage() {
  const filters = useSearch({ from: "/authed/privat" });
  const navigate = useNavigate();
  return (
    <TaskSpaceProvider value={usePrivateSpace()}>
      <TasksView
        filters={filters}
        onChange={(changed) => void navigate({ to: "/privat", search: parseTaskFilters({ ...filters, ...changed }), replace: true })}
        page={{ icon: <LockOutlinedIcon />, title: "Privat", notice: <Notice /> }}
      />
    </TaskSpaceProvider>
  );
}

export function PrivateTaskPage() {
  return (
    <TaskSpaceProvider value={usePrivateSpace()}>
      <TaskPage />
    </TaskSpaceProvider>
  );
}

// Not the description of the header, which narrow windows leave out.
function Notice() {
  const [open, setOpen] = useState(false);
  return (
    <Typography variant="body2" color="textSecondary" component="div" sx={{ flexShrink: 0, maxWidth: 720 }}>
      <span>Andere sehen diese Aufgaben nicht. Wer dein Passwort zurücksetzen darf oder den Server verwaltet, könnte aber technisch darauf zugreifen.</span>{" "}
      <Button size="small" color="inherit" aria-expanded={open} onClick={() => setOpen(!open)} sx={{ p: 0, minWidth: 0, verticalAlign: "baseline", textDecoration: "underline" }}>
        Wer ist das?
      </Button>
      {open && <div>Gemeint sind Admins deines Vereins und Betreiber der App.</div>}
    </Typography>
  );
}
