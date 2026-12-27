import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type ChangeEvent } from "react";

import { deleteOwnPictureMutation, saveOwnPictureMutation } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { UserAvatar } from "../../shared/UserAvatar";
import { meQueryKey, useMe } from "../auth/session";
import { squarePicture } from "./squarePicture";
import { useOwnPicture } from "./useOwnPicture";

export function PictureEditor() {
  const { user } = useMe();
  const picture = useOwnPicture();
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [preparing, setPreparing] = useState(false);
  const [unreadable, setUnreadable] = useState(false);
  const reloadMe = () => queryClient.invalidateQueries({ queryKey: meQueryKey });
  const save = useMutation({ ...saveOwnPictureMutation(), onSuccess: reloadMe });
  const remove = useMutation({ ...deleteOwnPictureMutation(), onSuccess: reloadMe });
  const hasPicture = user.pictureUpdatedAt !== undefined;

  const choose = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Otherwise choosing the same file again would not fire the event.
    e.target.value = "";
    if (!file) {
      return;
    }
    save.reset();
    remove.reset();
    setUnreadable(false);
    setPreparing(true);
    try {
      save.mutate({ body: await squarePicture(file) });
    } catch {
      setUnreadable(true);
    } finally {
      setPreparing(false);
    }
  };

  const removePicture = () => {
    save.reset();
    setUnreadable(false);
    remove.mutate({});
  };

  return (
    <Stack spacing={2.5}>
      {save.isSuccess && <Alert severity="success">Dein Bild wurde gespeichert.</Alert>}
      {remove.isSuccess && <Alert severity="success">Dein Bild wurde entfernt.</Alert>}
      {unreadable && <Alert severity="error">Dieses Bild lässt sich nicht öffnen. Bitte wähle ein anderes Foto (JPEG, PNG oder WebP).</Alert>}
      <ErrorAlert error={save.error ?? remove.error} />
      <Stack direction={{ xs: "column", sm: "row" }} spacing={3} sx={{ alignItems: "center" }}>
        <UserAvatar name={user.displayName} picture={picture} size={128} />
        <Stack spacing={1.5} sx={{ alignItems: { xs: "stretch", sm: "flex-start" } }}>
          <Typography color="textSecondary">Zurzeit siehst nur du dein Bild. Andere sehen deine Anfangsbuchstaben.</Typography>
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden aria-label="Bilddatei" onChange={(e) => void choose(e)} />
          <Button variant="outlined" size="large" loading={preparing || save.isPending} disabled={remove.isPending} onClick={() => input.current?.click()}>
            {hasPicture ? "Anderes Bild auswählen" : "Bild auswählen"}
          </Button>
          {hasPicture && (
            <Button size="large" loading={remove.isPending} disabled={preparing || save.isPending} onClick={removePicture}>
              Bild entfernen
            </Button>
          )}
        </Stack>
      </Stack>
    </Stack>
  );
}
