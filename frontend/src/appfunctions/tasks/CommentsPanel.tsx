import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import type { TaskDetail } from "../../api/gen";
import { addTaskCommentMutation } from "../../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../../features/auth/session";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDateTime } from "../../shared/format";
import { Panel } from "../../shared/Panel";
import { PagedList } from "../../shared/PagedList";
import { UserAvatar } from "../../shared/UserAvatar";
import { usePages } from "../../shared/usePages";
import { useTaskUpdates } from "./queries";

export function CommentsPanel({ detail: { task, comments } }: { detail: TaskDetail }) {
  const { id: tenantId } = useTenant();
  const [text, setText] = useState("");
  // The latest comment comes first, right below the field for the next one.
  const pages = usePages(comments.toReversed(), 10);
  const add = useMutation({ ...addTaskCommentMutation(), ...useTaskUpdates() });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    add.mutate({ path: { tenantId, taskId: task.id }, body: { text } }, { onSuccess: () => setText("") });
  };

  return (
    <Panel title="Kommentare">
      <Stack spacing={2.5}>
        <ErrorAlert error={add.error} />
        <Stack component="form" spacing={1.5} onSubmit={submit} sx={{ alignItems: "flex-start" }}>
          <TextField
            fullWidth
            multiline
            minRows={2}
            label="Dein Kommentar"
            value={text}
            onChange={(e) => setText(e.target.value)}
            slotProps={{ htmlInput: { maxLength: 10000, readOnly: add.isPending } }}
          />
          <Button type="submit" variant="outlined" loading={add.isPending} disabled={!text.trim()}>
            Kommentar senden
          </Button>
        </Stack>
        {comments.length === 0 && <Typography color="textSecondary">Noch keine Kommentare.</Typography>}
        {comments.length > 0 && (
          <PagedList label="Bisherige Kommentare" pager={pages.pager} variant="embedded">
            <Stack spacing={2.5}>
              {pages.rows.map((c) => (
                <Stack key={c.id} direction="row" spacing={1.5}>
                  <UserAvatar name={c.author.displayName} />
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="body2" color="textSecondary">
                      <Box component="strong" sx={{ color: "text.primary" }}>
                        {c.author.displayName}
                      </Box>
                      {" · "}
                      {formatDateTime(c.createdAt)}
                    </Typography>
                    <Typography sx={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{c.text}</Typography>
                  </Box>
                </Stack>
              ))}
            </Stack>
          </PagedList>
        )}
      </Stack>
    </Panel>
  );
}
