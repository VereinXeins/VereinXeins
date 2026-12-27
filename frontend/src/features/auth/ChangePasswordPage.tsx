import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import { useNavigate } from "@tanstack/react-router";

import { PageHeader } from "../../shared/PageHeader";
import { ChangePasswordForm } from "./ChangePasswordForm";
import { useMe } from "./session";

export function ChangePasswordPage() {
  const me = useMe();
  const navigate = useNavigate();
  const forced = me.user.mustChangePassword;

  return (
    <>
      <PageHeader title="Passwort ändern" description="Andere Anmeldungen mit diesem Konto werden dabei beendet." />
      <Card sx={{ maxWidth: 480 }}>
        <CardContent>
          <ChangePasswordForm mainAction onChanged={forced ? () => navigate({ to: "/" }) : undefined} />
        </CardContent>
      </Card>
    </>
  );
}
