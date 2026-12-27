import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

import type { Member } from "../../api/gen";
import { allTargetGroups, targetGroupLabel } from "../../shared/format";
import { Meter } from "../../shared/Meter";
import { Panel } from "../../shared/Panel";

export function TargetGroupsPanel({ members }: { members: Member[] }) {
  return (
    <Panel title="Mitglieder nach Zielgruppe">
      <Stack spacing={2}>
        {allTargetGroups.map((group) => {
          const count = members.filter((m) => m.targetGroups.includes(group)).length;
          return (
            <div key={group}>
              <Stack direction="row" sx={{ justifyContent: "space-between", mb: 0.5 }}>
                <Typography variant="body2">{targetGroupLabel[group]}</Typography>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {count}
                </Typography>
              </Stack>
              <Meter value={count} max={members.length} label={`Anteil ${targetGroupLabel[group]}`} />
            </div>
          );
        })}
      </Stack>
    </Panel>
  );
}
