import AccountCircleOutlinedIcon from "@mui/icons-material/AccountCircleOutlined";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

import { isEmail } from "../../shared/format";
import { PageHeader } from "../../shared/PageHeader";
import { Panel } from "../../shared/Panel";
import { ChangePasswordForm } from "../auth/ChangePasswordForm";
import { useMe } from "../auth/session";
import { NameForm } from "./NameForm";
import { OwnTenants } from "./OwnTenants";
import { PictureEditor } from "./PictureEditor";

export function ProfilePage() {
  const me = useMe();

  // Another tab can sign in as someone else; the key keeps input of one account from ending up in the other.
  return (
    <Box key={me.user.id} sx={{ maxWidth: 720 }}>
      <PageHeader icon={<AccountCircleOutlinedIcon />} title="Mein Profil" description="Dein Bild, dein Name und dein Passwort." />
      <Stack spacing={3}>
        <Panel title="Dein Bild">
          <PictureEditor />
        </Panel>
        <Panel title="Dein Name">
          <NameForm />
        </Panel>
        <Panel title={isEmail(me.user.username) ? "Deine E-Mail-Adresse" : "Dein Anmeldename"}>
          <Typography sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>{me.user.username}</Typography>
          <Typography color="textSecondary" sx={{ mt: 1 }}>
            Damit meldest du dich an. Das lässt sich zurzeit nicht ändern.
          </Typography>
        </Panel>
        <Panel title="Deine Vereine">
          <OwnTenants />
        </Panel>
        <Panel title="Dein Passwort">
          <Typography color="textSecondary" sx={{ mb: 2.5 }}>
            Nach dem Ändern bleibst du hier angemeldet. Auf allen anderen Geräten musst du dich neu anmelden.
          </Typography>
          <ChangePasswordForm />
        </Panel>
      </Stack>
    </Box>
  );
}
